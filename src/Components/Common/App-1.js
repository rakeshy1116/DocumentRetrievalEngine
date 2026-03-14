import axios from 'axios';
import React, { Component } from 'react';
import { Navigate } from 'react-router-dom';
import * as ReactBootStrap from 'react-bootstrap';
import LinearProgress from '@mui/material/LinearProgress';

class App extends Component {

  state = {
    selectedFile: null,
    percentage: 0,
    loading: true,
    pdf1Name: '',
    pdf1Score: 0,
    pdf1Link: '',
    pdf2Name: '',
    pdf2Score: 0,
    pdf2Link: '',
    resultsReady: false,
    navigateToLogin: false,
  };

  onFileChange = (event) => {
    this.setState({ selectedFile: event.target.files[0] });
  };

  onFileUpload = () => {
    const { selectedFile } = this.state;
    if (!selectedFile) return;

    this.setState({ loading: false, resultsReady: false });

    const formData = new FormData();
    formData.append('File', selectedFile);

    const options = {
      onUploadProgress: (progressEvent) => {
        const { loaded, total } = progressEvent;
        const percent = Math.floor((loaded * 100) / total);
        if (percent < 100) {
          this.setState({ percentage: percent });
        }
      },
    };

    axios
      .post('api/uploadfile', formData, options)
      .then((res) => {
        this.setState({
          pdf1Link: res.data.pdf1Link,
          pdf1Name: res.data.pdf1Name,
          pdf1Score: res.data.pdf1Score,
          pdf2Link: res.data.pdf2Link,
          pdf2Name: res.data.pdf2Name,
          pdf2Score: res.data.pdf2Score,
          percentage: 100,
          loading: true,
          resultsReady: true,
        });
      })
      .catch((err) => {
        console.error('Upload failed:', err);
        this.setState({ loading: true });
      });
  };

  logout = () => {
    sessionStorage.removeItem('Auth Token');
    this.setState({ navigateToLogin: true });
  };

  renderFileDetails = () => {
    const { selectedFile } = this.state;
    if (!selectedFile) {
      return (
        <div style={{ paddingTop: '20px' }}>
          <h4>Choose a file before pressing Upload</h4>
        </div>
      );
    }
    return (
      <div style={{ paddingTop: '20px' }}>
        <h5>Selected: {selectedFile.name}</h5>
        <p>Type: {selectedFile.type}</p>
      </div>
    );
  };

  renderResults = () => {
    const { resultsReady, pdf1Name, pdf1Link, pdf1Score, pdf2Name, pdf2Link, pdf2Score } = this.state;
    if (!resultsReady) return null;
    return (
      <div style={{ paddingTop: '20px' }}>
        <h5>Similar Documents</h5>
        <div style={{ marginBottom: '16px' }}>
          <p>
            <a href={pdf1Link} target="_blank" rel="noreferrer">
              {pdf1Name}
            </a>{' '}
            <span style={{ color: 'grey', fontSize: '0.85em' }}>(score: {pdf1Score})</span>
          </p>
          <LinearProgress variant="determinate" value={85} color="secondary" />
        </div>
        <div>
          <p>
            <a href={pdf2Link} target="_blank" rel="noreferrer">
              {pdf2Name}
            </a>{' '}
            <span style={{ color: 'grey', fontSize: '0.85em' }}>(score: {pdf2Score})</span>
          </p>
          <LinearProgress variant="determinate" value={60} color="secondary" />
        </div>
      </div>
    );
  };

  render() {
    const { loading, navigateToLogin } = this.state;

    if (navigateToLogin) {
      return <Navigate to="/login" replace />;
    }

    return (
      <div style={{ paddingTop: '50px', maxWidth: '700px', margin: '0 auto' }}>
        <h3 style={{ color: 'green' }}>Document Retrieval Engine</h3>

        <div style={{ paddingTop: '30px', paddingBottom: '30px' }}>
          <input type="file" accept=".pdf" onChange={this.onFileChange} />
          <button
            onClick={this.onFileUpload}
            disabled={!this.state.selectedFile}
            style={{ marginLeft: '12px' }}
          >
            Upload
          </button>
          {!loading && <ReactBootStrap.Spinner animation="border" style={{ marginLeft: '12px' }} />}
        </div>

        {this.renderFileDetails()}
        {this.renderResults()}

        <div style={{ paddingTop: '30px' }}>
          <button onClick={this.logout}>Log out</button>
        </div>
      </div>
    );
  }
}

export default App;
