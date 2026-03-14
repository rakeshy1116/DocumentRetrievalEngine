import axios from 'axios';
import React, { Component } from 'react';
import { Navigate } from 'react-router-dom';
import * as ReactBootStrap from 'react-bootstrap';
import LinearProgress from '@mui/material/LinearProgress';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';

// FAISS returns L2 distances — lower means more similar.
// Convert to a 0-100 similarity bar by inverting relative to the worst score.
function toSimilarityPct(scores) {
  const max = Math.max(...scores);
  if (max === 0) return scores.map(() => 100);
  return scores.map((s) => Math.round((1 - s / (max * 1.5)) * 100));
}

class App extends Component {
  state = {
    // tab: 0 = PDF upload, 1 = text search
    tab: 0,

    // PDF upload
    selectedFile: null,
    uploading: false,

    // Text search
    searchText: '',
    searching: false,

    // Shared results
    results: [],
    resultsReady: false,

    // Error
    errorMessage: '',

    navigateToLogin: false,
  };

  // -------------------------------------------------------------------------
  // PDF upload
  // -------------------------------------------------------------------------

  onFileChange = (event) => {
    this.setState({ selectedFile: event.target.files[0], errorMessage: '' });
  };

  onFileUpload = () => {
    const { selectedFile } = this.state;
    if (!selectedFile) return;

    this.setState({ uploading: true, resultsReady: false, errorMessage: '' });

    const formData = new FormData();
    formData.append('File', selectedFile);

    axios
      .post('api/uploadfile?k=5', formData)
      .then((res) => {
        this.setState({
          results: res.data.results || [],
          uploading: false,
          resultsReady: true,
        });
      })
      .catch((err) => {
        const msg =
          err.response?.data?.error || 'Upload failed. Please try again.';
        this.setState({ uploading: false, errorMessage: msg });
      });
  };

  // -------------------------------------------------------------------------
  // Text search
  // -------------------------------------------------------------------------

  onSearchTextChange = (event) => {
    this.setState({ searchText: event.target.value, errorMessage: '' });
  };

  onSearchSubmit = () => {
    const { searchText } = this.state;
    if (!searchText.trim()) return;

    this.setState({ searching: true, resultsReady: false, errorMessage: '' });

    axios
      .post('api/search', { text: searchText, k: 5 })
      .then((res) => {
        this.setState({
          results: res.data.results || [],
          searching: false,
          resultsReady: true,
        });
      })
      .catch((err) => {
        const msg =
          err.response?.data?.error || 'Search failed. Please try again.';
        this.setState({ searching: false, errorMessage: msg });
      });
  };

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  logout = () => {
    sessionStorage.removeItem('Auth Token');
    this.setState({ navigateToLogin: true });
  };

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------

  renderPdfTab = () => {
    const { selectedFile, uploading } = this.state;
    return (
      <div style={{ paddingTop: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <input type="file" accept=".pdf" onChange={this.onFileChange} />
          <button onClick={this.onFileUpload} disabled={!selectedFile || uploading}>
            Upload
          </button>
          {uploading && <ReactBootStrap.Spinner animation="border" size="sm" />}
        </div>
        {selectedFile && (
          <p style={{ marginTop: '8px', color: '#555', fontSize: '0.9em' }}>
            Selected: <strong>{selectedFile.name}</strong>
          </p>
        )}
      </div>
    );
  };

  renderTextSearchTab = () => {
    const { searchText, searching } = this.state;
    return (
      <div style={{ paddingTop: '24px' }}>
        <TextField
          label="Enter title and/or abstract"
          multiline
          minRows={4}
          fullWidth
          variant="outlined"
          value={searchText}
          onChange={this.onSearchTextChange}
          placeholder="Paste a paper title or title[SEP]abstract here..."
        />
        <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            onClick={this.onSearchSubmit}
            disabled={!searchText.trim() || searching}
          >
            Search
          </button>
          {searching && <ReactBootStrap.Spinner animation="border" size="sm" />}
        </div>
      </div>
    );
  };

  renderResults = () => {
    const { resultsReady, results } = this.state;
    if (!resultsReady || results.length === 0) return null;

    const scores = results.map((r) => r.score);
    const pcts = toSimilarityPct(scores);

    return (
      <div style={{ paddingTop: '24px' }}>
        <h5>Similar Documents ({results.length} found)</h5>
        {results.map((doc, idx) => (
          <div
            key={idx}
            style={{
              marginBottom: '20px',
              padding: '12px',
              border: '1px solid #e0e0e0',
              borderRadius: '6px',
            }}
          >
            <p style={{ margin: '0 0 4px' }}>
              <strong>
                {doc.link ? (
                  <a href={doc.link} target="_blank" rel="noreferrer">
                    {doc.title || doc.name}
                  </a>
                ) : (
                  doc.title || doc.name
                )}
              </strong>
              {doc.title && doc.title !== doc.name && (
                <span style={{ color: '#888', fontSize: '0.85em', marginLeft: '8px' }}>
                  ({doc.name})
                </span>
              )}
            </p>
            <p style={{ margin: '0 0 6px', color: '#666', fontSize: '0.85em' }}>
              L2 distance: {doc.score}
            </p>
            <LinearProgress
              variant="determinate"
              value={pcts[idx]}
              color="secondary"
              style={{ height: '6px', borderRadius: '3px' }}
            />
          </div>
        ))}
      </div>
    );
  };

  // -------------------------------------------------------------------------
  // Main render
  // -------------------------------------------------------------------------

  render() {
    const { tab, navigateToLogin, errorMessage } = this.state;

    if (navigateToLogin) {
      return <Navigate to="/login" replace />;
    }

    return (
      <div style={{ paddingTop: '50px', maxWidth: '700px', margin: '0 auto', paddingBottom: '60px' }}>
        <h3 style={{ color: 'green' }}>Document Retrieval Engine</h3>

        <Tabs
          value={tab}
          onChange={(_, v) => this.setState({ tab: v, resultsReady: false, errorMessage: '' })}
          style={{ marginTop: '16px' }}
        >
          <Tab label="Upload PDF" />
          <Tab label="Search by Text" />
        </Tabs>

        {tab === 0 && this.renderPdfTab()}
        {tab === 1 && this.renderTextSearchTab()}

        {errorMessage && (
          <Alert severity="error" style={{ marginTop: '16px' }}>
            {errorMessage}
          </Alert>
        )}

        {this.renderResults()}

        <div style={{ paddingTop: '40px' }}>
          <button onClick={this.logout}>Log out</button>
        </div>
      </div>
    );
  }
}

export default App;
