import { useState, useEffect, useRef, useCallback } from "react";
import { mrSearch, mrProject, MrItem } from "../store";

type Sort = "downloads" | "follows" | "newest" | "updated";

interface State {
  page: number; perPage: number; total: number;
  query: string; sort: Sort; cat: string;
  facets: string[][];
}

export function useSearch(type: string, defaultPerPage: number | 'auto' = 20) {
  // Guard against 'auto' — must always pass a number to the API
  const safePerPage = typeof defaultPerPage === 'number' && defaultPerPage > 0 ? defaultPerPage : 20;
  const [state, setState] = useState<State>({
    page: 0, perPage: safePerPage, total: 0,
    query: "", sort: "downloads", cat: "All", facets: [],
  });
  const [items, setItems] = useState<MrItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    ctrl.current?.abort();
    const ac = new AbortController();
    ctrl.current = ac;
    setLoading(true); setError(null);

    const catFacets = state.cat && state.cat !== "All" ? [[`categories:${state.cat.toLowerCase()}`]] : [];
    const allFacets = [...catFacets, ...state.facets];

    mrSearch(type, state.query, allFacets, state.perPage, state.page * state.perPage, state.sort, ac.signal)
      .then((r) => {
        // Pre-load full gallery data for shaders from the projects API (search endpoint doesn't return complete gallery)
        if (type === 'shader' && r.hits.length > 0) {
          (async () => {
            for (const item of r.hits) {
              if (ac.signal.aborted) break;
              try {
                const projectData = await mrProject(item.id, ac.signal);
                if (!projectData || !projectData.gallery || ac.signal.aborted) continue;
                const galleryUrls = (Array.isArray(projectData.gallery) ? projectData.gallery : [])
                  .map((g: any) => typeof g === 'object' && g.url ? g.url : g)
                  .filter(Boolean);
                // Only update if we got more images than we already have
                if (galleryUrls.length <= (item.gallery?.length || 0) && item.gallery) continue;
                const featuredImage = galleryUrls.length > 0 && projectData.gallery[0]?.featured
                  ? galleryUrls[0] : (galleryUrls.length > 0 ? galleryUrls[0] : undefined);
                setItems(prev => prev.map((p) =>
                  p.id === item.id ? { ...p, featured_image: featuredImage || p.featured_image, gallery: galleryUrls } : p
                ));
              } catch {}
              // Small delay between requests to avoid Modrinth rate limiting
              await new Promise(r => setTimeout(r, 150));
            }
          })();
        }
        
        setItems(r.hits); 
        setState((s) => ({ ...s, total: r.total })); 
        setLoading(false);
      })
      .catch((e) => { if (e.name === "AbortError") return; setError(e.message); setLoading(false); });

    return () => ac.abort();
  }, [type, state.query, state.page, state.perPage, state.sort, state.cat, JSON.stringify(state.facets), refreshKey]);

  const setQuery = useCallback((q: string) => setState((s) => ({ ...s, query: q, page: 0 })), []);
  const setPage = useCallback((p: number) => setState((s) => ({ ...s, page: p })), []);
  const setSort = useCallback((sort: Sort) => setState((s) => ({ ...s, sort, page: 0 })), []);
  const setCat = useCallback((cat: string) => setState((s) => ({ ...s, cat, page: 0 })), []);
  const setFacets = useCallback((facets: string[][]) => setState((s) => ({ ...s, facets, page: 0 })), []);
  const setPerPage = useCallback((perPage: number) => setState((s) => ({ ...s, perPage, page: 0 })), []);
  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  return { items, loading, error, state, setQuery, setPage, setSort, setCat, setFacets, setPerPage, refresh };
}
