// The browser side: takes over the page the server rendered, with the same page data (#kit-data).
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { readKitData } from './kit-data';

hydrateRoot(
  document.getElementById('root')!,
  <StrictMode>
    <BrowserRouter>
      <App data={readKitData()} />
    </BrowserRouter>
  </StrictMode>,
);
