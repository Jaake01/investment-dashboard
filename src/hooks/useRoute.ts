import { useEffect, useState } from 'react';

export type Page = 'overview' | 'holdings' | 'analysis' | 'realized' | 'settings';
const PAGES: Page[] = ['overview', 'holdings', 'analysis', 'realized', 'settings'];

function currentPage(): Page {
  const name = window.location.hash.replace(/^#\/?/, '') as Page;
  return PAGES.includes(name) ? name : 'overview';
}

export function hrefFor(page: Page): string {
  return `#/${page === 'overview' ? '' : page}`;
}

// Hash routes: GitHub Pages can't rewrite unknown paths to index.html.
export function useRoute(): Page {
  const [page, setPage] = useState(currentPage);
  useEffect(() => {
    const onChange = () => {
      setPage(currentPage());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return page;
}
