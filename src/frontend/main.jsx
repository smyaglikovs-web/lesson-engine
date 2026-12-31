import { polyfill } from 'mobile-drag-drop';
import { scrollBehaviourDragImageTranslateOverride } from 'mobile-drag-drop/scroll-behaviour';
import 'mobile-drag-drop/default.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { FeedbackProvider } from './components/ui/FeedbackProvider.jsx';

// Same pinned MIT touch fallback as the previous CDN scripts; modern native
// drag support is feature detected by the library. All exercise buttons also
// remain usable by tap/keyboard if a browser does not support native drag.
polyfill({dragImageTranslateOverride:scrollBehaviourDragImageTranslateOverride});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <FeedbackProvider>
      <App />
    </FeedbackProvider>
  </React.StrictMode>
);
