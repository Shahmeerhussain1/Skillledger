import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './state.jsx';
import App from './App.jsx';
import './styles.css';
import './cv.css';
import './portfolio.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AppProvider><App /></AppProvider>
  </BrowserRouter>
);
