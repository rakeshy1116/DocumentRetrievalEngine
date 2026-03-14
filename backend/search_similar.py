# import required packages
from transformers import AutoTokenizer, AutoModel
import torch
import requests
from datasets import Dataset
from bs4 import BeautifulSoup
from flask import Flask, request, jsonify
from flask_cors import CORS
import os
import pickle
from io import BytesIO
from pathlib import Path
from botocore.exceptions import ClientError
import logging
import boto3

app = Flask(__name__)
CORS(app)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Model
# ---------------------------------------------------------------------------

tokenizer = AutoTokenizer.from_pretrained('allenai/specter')
model = AutoModel.from_pretrained('allenai/specter')


def convert_text_to_embeddings(text):
    inputs = tokenizer(text, padding=True, truncation=True,
                       return_tensors="pt", max_length=512)
    result = model(**inputs)
    embeddings = result.last_hidden_state[:, 0, :]
    return embeddings


# ---------------------------------------------------------------------------
# AWS S3  —  credentials come from environment variables so they are never
# hard-coded in source.  Set AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and
# (if using temporary credentials) AWS_SESSION_TOKEN in your environment or
# K8s secret before starting the container.
# ---------------------------------------------------------------------------

s3 = boto3.client(
    's3',
    aws_access_key_id=os.environ.get('AWS_ACCESS_KEY_ID', ''),
    aws_secret_access_key=os.environ.get('AWS_SECRET_ACCESS_KEY', ''),
    aws_session_token=os.environ.get('AWS_SESSION_TOKEN', '') or None,
)
BUCKET_NAME = os.environ.get('S3_BUCKET_NAME', 'document-retreival-dcsc')

# ---------------------------------------------------------------------------
# Index — build once on first run, reload on subsequent runs
# ---------------------------------------------------------------------------

text_list_map = {}
dataset1 = Dataset.from_dict({})
pdfs_list = []

index_file = Path("saved_index.faiss")
if not index_file.is_file():
    folder_dir = "./docus"
    files_list = []
    text_list = []
    grobid_url = os.environ.get('GROBID_URL', 'http://localhost:8070')
    for docu in os.listdir(folder_dir):
        url = f'{grobid_url}/api/processFulltextDocument'
        xml = requests.post(url, files={'input': open(f'{folder_dir}/{docu}', 'rb')}).text
        soup = BeautifulSoup(xml, 'xml')
        files_list.append(docu)
        names_abs = soup.find_all('abstract')
        names_title = soup.find_all('title')
        abs_text = names_abs[0].text if names_abs else ''
        tit_text = names_title[0].text if names_title else docu
        text_list.append(tit_text + '[SEP]' + abs_text)

    my_dict = {'text': text_list, 'location': files_list}
    dataset1 = Dataset.from_dict(my_dict)
    ds_with_embeddings = dataset1.map(
        lambda example: {'embeddings': convert_text_to_embeddings(example['text'])},
        batched=True, batch_size=64)
    ds_with_embeddings.add_faiss_index(column='embeddings')
    ds_with_embeddings.save_faiss_index('embeddings', 'saved_index.faiss')

    with open('saved_dictionary.pkl', 'wb') as f:
        pickle.dump(my_dict, f)

folder_dir = "./docus"
for pdf in os.listdir(folder_dir):
    pdfs_list.append(pdf)

with open('saved_dictionary.pkl', 'rb') as handle:
    text_list_map = pickle.load(handle)

dataset1 = Dataset.from_dict(text_list_map)
dataset1.load_faiss_index('embeddings', 'saved_index.faiss')

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

GROBID_URL = os.environ.get('GROBID_URL', 'http://localhost:8070')


def pdf_to_text(file_path):
    """Extract (title, query_string) from a PDF via GROBID."""
    url = f'{GROBID_URL}/api/processFulltextDocument'
    xml = requests.post(url, files={'input': open(file_path, 'rb')}).text
    soup = BeautifulSoup(xml, 'xml')

    names_title = soup.find_all('title')
    names_abs = soup.find_all('abstract')

    if not names_title:
        raise ValueError('GROBID could not extract a title from this PDF.')
    if not names_abs:
        raise ValueError('GROBID could not extract an abstract from this PDF.')

    title = names_title[0].text
    abstract = names_abs[0].text
    return title, title + '[SEP]' + abstract


def search(text, k=5):
    """Return the top-k most similar documents as a list of dicts."""
    k = min(k, len(text_list_map['text']))
    embedding = convert_text_to_embeddings(text)
    scores, retrieved = dataset1.get_nearest_examples(
        'embeddings', embedding.detach().numpy(), k=k)

    results = []
    for i in range(k):
        raw_text = retrieved['text'][i]
        location = text_list_map['location'][text_list_map['text'].index(raw_text)]
        extracted_title = raw_text.split('[SEP]')[0].strip()
        results.append({
            'name': location,
            'title': extracted_title,
            'score': round(float(scores[i]), 4),
        })
    return results


def generate_presigned_urls(results):
    """Add a presigned S3 URL to each result dict in-place."""
    for result in results:
        try:
            result['link'] = s3.generate_presigned_url(
                'get_object',
                Params={'Bucket': BUCKET_NAME, 'Key': result['name']},
                ExpiresIn=3000,
            )
        except ClientError as e:
            logger.error('Failed to generate presigned URL for %s: %s', result['name'], e)
            result['link'] = ''
    return results

# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.route('/api/health', methods=['GET'])
def health():
    """Liveness / readiness probe."""
    return jsonify({
        'status': 'ok',
        'model': 'allenai/specter',
        'indexed_documents': len(text_list_map.get('text', [])),
    })


@app.route('/api/uploadfile', methods=['POST'])
def find_document():
    """Upload a PDF and return the k most similar documents."""
    if 'File' not in request.files:
        return jsonify({'error': 'No file provided.'}), 400

    k = min(int(request.args.get('k', 5)), 10)

    pdf_file = request.files['File']
    file_bytes = pdf_file.read()

    # Write to a temp file for GROBID
    with open('temporary.pdf', 'wb') as f:
        f.write(file_bytes)

    try:
        title, query_text = pdf_to_text('temporary.pdf')
    except (ValueError, IndexError) as e:
        os.remove('temporary.pdf')
        return jsonify({'error': str(e)}), 422

    # Upload to S3 under the paper's own title
    dest_key = f'{title}.pdf'
    os.rename('temporary.pdf', dest_key)
    try:
        s3.upload_file(Bucket=BUCKET_NAME, Filename=dest_key, Key=dest_key)
    except ClientError as e:
        logger.error('S3 upload failed: %s', e)
    finally:
        if os.path.exists(dest_key):
            os.remove(dest_key)

    results = search(query_text, k=k)
    results = generate_presigned_urls(results)

    return jsonify({'results': results})


@app.route('/api/search', methods=['POST'])
def search_by_text():
    """Search by providing title and/or abstract as plain text (no PDF needed).

    Request body (JSON):
        {
            "text": "Paper title[SEP]Abstract text...",
            "k": 5          # optional, default 5, max 10
        }
    """
    data = request.get_json(silent=True)
    if not data or 'text' not in data:
        return jsonify({'error': 'Request body must be JSON with a "text" field.'}), 400

    query_text = data['text'].strip()
    if not query_text:
        return jsonify({'error': '"text" must not be empty.'}), 400

    k = min(int(data.get('k', 5)), 10)

    results = search(query_text, k=k)
    results = generate_presigned_urls(results)

    return jsonify({'results': results})


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=8080, debug=True)
