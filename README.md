# Similar Document Retrieval Engine

A full-stack web application that enables users to upload research papers (PDFs) and retrieve the most semantically similar documents from a pre-indexed corpus. Built with React, Flask, SPECTER embeddings, and FAISS for efficient similarity search — deployed on AWS EKS via Docker and Kubernetes.

---

## Demo

Upload a research paper PDF **or paste a title/abstract directly** → the engine extracts (or receives) the title and abstract, converts them to a semantic vector embedding, performs a nearest-neighbor search over the indexed corpus, and returns the top-k most similar documents (default 5, configurable up to 10) with direct download links from AWS S3.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                         User Browser                        │
│              React Frontend (Firebase Auth)                 │
└────────────────────────┬────────────────────────────────────┘
                         │ POST /api/uploadfile (PDF)
                         ▼
┌─────────────────────────────────────────────────────────────┐
│                   Flask REST API (Python)                    │
│                                                             │
│  1. Receive PDF                                             │
│  2. Extract title + abstract via GROBID                     │
│  3. Generate embedding via SPECTER (allenai/specter)        │
│  4. Query FAISS index for top-2 nearest neighbors           │
│  5. Generate pre-signed S3 URLs for matched documents       │
│  6. Return JSON response with names, scores, and links      │
└────────┬─────────────────────────────────────┬──────────────┘
         │                                     │
         ▼                                     ▼
┌─────────────────┐                 ┌─────────────────────────┐
│   GROBID Service│                 │      AWS S3 Bucket      │
│  (PDF → XML)    │                 │  (Document Storage)     │
└─────────────────┘                 └─────────────────────────┘
```

**Indexing pipeline** (runs once on startup if no saved index exists):
1. Reads all PDFs from the `./docus` folder
2. Extracts structured metadata (title + abstract) using GROBID
3. Concatenates `title[SEP]abstract` and feeds it to the SPECTER transformer model
4. Builds a FAISS index over all document embeddings
5. Saves the index (`saved_index.faiss`) and document map (`saved_dictionary.pkl`) for fast subsequent loads

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, React Router, Bootstrap, Material UI |
| Auth | Firebase Authentication |
| Backend | Python 3.9, Flask 2.2, Flask-CORS |
| NLP Model | [SPECTER](https://huggingface.co/allenai/specter) (Allen AI) via HuggingFace Transformers |
| Similarity Search | Facebook AI Similarity Search (FAISS) |
| PDF Parsing | [GROBID](https://github.com/kermitt2/grobid) |
| Document Storage | AWS S3 |
| Containerization | Docker, Docker Compose |
| Orchestration | Kubernetes (AWS EKS) |

---

## Project Structure

```
DocumentRetrievalEngine/
├── backend/
│   ├── search_similar.py       # Flask API + FAISS search logic
│   ├── requirements.txt        # Python dependencies
│   ├── Dockerfile              # Backend container
│   ├── docus/                  # Pre-indexed PDF corpus
│   ├── saved_index.faiss       # Persisted FAISS index
│   └── saved_dictionary.pkl    # Document-to-location mapping
├── src/
│   └── Components/Common/
│       ├── App-1.js            # Main upload + results component
│       ├── Form.js             # Login / Register form
│       ├── Home.js             # Auth-guarded home page
│       └── upload-service.js   # Axios upload helper
├── public/                     # Static assets
├── Dockerfile                  # Frontend nginx container
├── docker-compose.yml          # Multi-service local dev setup
├── api-deployment.yaml         # K8s deployment — Flask API
├── api-service.yaml            # K8s service — Flask API
├── client-deployment.yaml      # K8s deployment — React app
├── client-service.yaml         # K8s service — React app
├── grobid-deployment.yaml      # K8s deployment — GROBID
└── grobid-service.yaml         # K8s service — GROBID
```

---

## Getting Started

### Prerequisites

- [Docker](https://www.docker.com/) and Docker Compose
- AWS account with an S3 bucket
- AWS credentials (Access Key ID, Secret Access Key, Session Token)

### 1. Configure AWS credentials

Set the following environment variables before starting the containers (credentials are never stored in source code):

```bash
export AWS_ACCESS_KEY_ID=YOUR_ACCESS_KEY
export AWS_SECRET_ACCESS_KEY=YOUR_SECRET_KEY
export AWS_SESSION_TOKEN=YOUR_SESSION_TOKEN   # only for temporary credentials
export S3_BUCKET_NAME=your-s3-bucket-name
export GROBID_URL=http://grobid:8070          # matches docker-compose service name
```

### 2. Add documents to the corpus

Place PDF files in `backend/docus/`. These will be indexed on first startup.

### 3. Run with Docker Compose

```bash
docker-compose up --build
```

This starts three services:
- **client** — React frontend on `http://localhost:3000`
- **api** — Flask backend on port `8080`
- **grobid** — PDF parsing service on port `8070`

### 4. Register and upload

1. Navigate to `http://localhost:3000`
2. Register a new account (Firebase Auth)
3. Upload a research paper PDF
4. View the two most similar documents returned from the corpus

---

## Kubernetes Deployment (AWS EKS)

Apply all manifests:

```bash
kubectl apply -f grobid-deployment.yaml
kubectl apply -f grobid-service.yaml
kubectl apply -f api-deployment.yaml
kubectl apply -f api-service.yaml
kubectl apply -f client-deployment.yaml
kubectl apply -f client-service.yaml
```

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Liveness probe — returns model name and indexed document count |
| `POST` | `/api/uploadfile?k=5` | Upload a PDF; returns top-k similar documents (default k=5, max 10) |
| `POST` | `/api/search` | Search by text without uploading a PDF |

### `GET /api/health`

```json
{
  "status": "ok",
  "model": "allenai/specter",
  "indexed_documents": 42
}
```

### `POST /api/uploadfile?k=5`

Form field: `File` (PDF binary).

Response:

```json
{
  "results": [
    {
      "name": "attention-is-all-you-need.pdf",
      "title": "Attention Is All You Need",
      "score": 8.32,
      "link": "https://s3.amazonaws.com/...presigned-url..."
    }
  ]
}
```

### `POST /api/search`

```json
{
  "text": "Attention Is All You Need[SEP]The dominant sequence transduction models...",
  "k": 5
}
```

Response format is identical to `/api/uploadfile`.

---

## How It Works

### Embedding Generation

The backend uses [SPECTER](https://arxiv.org/abs/2004.07180), a transformer model trained specifically on scientific paper citation graphs. It produces document-level embeddings that capture semantic meaning — papers that cite each other (i.e., are related) end up close together in embedding space.

```python
inputs = tokenizer(text, padding=True, truncation=True,
                   return_tensors="pt", max_length=512)
result = model(**inputs)
embeddings = result.last_hidden_state[:, 0, :]  # [CLS] token embedding
```

### Similarity Search with FAISS

FAISS provides an efficient approximate nearest-neighbor index over high-dimensional float vectors. Once the corpus is indexed, each query takes milliseconds regardless of corpus size:

```python
scores, results = dataset.get_nearest_examples('embeddings',
                    query_embedding.detach().numpy(), k=2)
```

---

## Dependencies

Key Python packages (`backend/requirements.txt`):

```
Flask==2.2.2
Flask-Cors==3.0.10
transformers==4.24.0
torch==1.10.2
faiss-cpu==1.7.3
datasets==2.7.1
beautifulsoup4==4.11.1
boto3
lxml==4.9.1
```

---

## License

MIT
