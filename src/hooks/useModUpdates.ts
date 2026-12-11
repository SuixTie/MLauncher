import { useState, useEffect, useCallback, useRef } from 'react';
import { useStore } from '../store';
import { checkModUpdates, ModUpdate } from '../utils/modUpdates';

interface UseUpdatesResult {
  updates: ModUpdate[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useModUpdates(modType: string): UseUpdatesResult {
  const { instances, selectedInstId } = useStore();
  const selInst = instances.find(i => i.id === selectedInstId);
  
  const [updates, setUpdates] = useState<ModUpdate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refreshKeyRef = useRef(0);

  const hasInstalledMods = selInst && selInst.installedMods.some(
    m => !m.id.startsWith('file_') && (!m.type || m.type === modType)
  );

  const refresh = useCallback(() => {
    refreshKeyRef.current += 1;
  }, []);

  useEffect(() => {
    if (!selInst || !hasInstalledMods) {
      setUpdates([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const key = refreshKeyRef.current;
    
    const fetchUpdates = async () => {
      setLoading(true);
      setError(null);
      
      try {
        const result = await checkModUpdates(
          selInst.installedMods,
          selInst.loader,
          selInst.version,
          modType
        );
        
        if (!cancelled && key === refreshKeyRef.current) {
          setUpdates(result);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled && key === refreshKeyRef.current) {
          setError(`Failed to check updates: ${err}`);
          setLoading(false);
        }
      }
    };

    fetchUpdates();
    
    return () => { cancelled = true; };
  }, [selInst?.id, JSON.stringify(selInst?.installedMods), modType, hasInstalledMods]);

  return { updates, loading, error, refresh };
}