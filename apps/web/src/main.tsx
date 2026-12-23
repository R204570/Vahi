import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { features } from './app/features.ts';
import { registerFeatures } from './app/registry.ts';
import { queryClient } from './lib/query.ts';
import { startPressFeedback } from './ui/press.ts';
import { startSmoothScroll } from './ui/smooth-scroll.ts';

import './ui/tokens/base.css';
import './ui/recipes/surface.css';
import './ui/recipes/stack.css';
import './ui/recipes/motion.css';
import './ui/tokens/site.css';

/**
 * Features register before the router is built, because the route tree is
 * derived from the registry. Doing it in this order is what lets a feature
 * contribute routes without the shell knowing it exists.
 */
registerFeatures(features);

// Imported after registration: the module builds its route tree at load time.
const { router } = await import('./app/router.tsx');

const container = document.getElementById('root');
if (!container) throw new Error('No #root element — index.html is not what we think it is.');

startSmoothScroll();
startPressFeedback();

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
