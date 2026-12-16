import { useEffect, useRef, useState } from 'react';

// Tracks an element's width so SVG charts can draw at true pixel size.
export function useWidth(initial = 640) {
  const ref = useRef(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth || initial);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [initial]);
  return [ref, w];
}

export function useHashRoute() {
  const parse = () => {
    const parts = (location.hash.replace(/^#\/?/, '') || 'overview').split('/');
    return { name: parts[0] || 'overview', arg: parts[1] || null };
  };
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (name, arg) => { location.hash = arg ? `#/${name}/${arg}` : `#/${name}`; };
