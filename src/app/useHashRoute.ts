import { useEffect, useState } from 'react';
import { parseHash, type RouteId } from './routes';

/** Enrutado por hash (#/revelar): funciona offline y en cualquier subcarpeta sin configurar el servidor. */
export function useHashRoute(): RouteId {
  const [route, setRoute] = useState<RouteId>(() => parseHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export const hrefFor = (id: RouteId) => `#/${id}`;
