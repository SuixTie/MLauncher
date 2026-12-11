import { invoke } from '@tauri-apps/api/core';

/**
 * Proxy для Modrinth API через Tauri backend.
 * Решает проблемы с CORS и повышает надёжность запросов.
 */
export async function fetchModrinthAPI<T = any>(
  endpoint: string,
  signal?: AbortSignal
): Promise<T> {
  const CDN = 'https://api.modrinth.com/v2';
  const url = endpoint.startsWith('http') ? endpoint : `${CDN}${endpoint}`;
  
  console.log('🔄 Fetching via Tauri proxy:', url);
  
  try {
    const responseText = await invoke<string>('fetch_modrinth_api', { url });
    return JSON.parse(responseText) as T;
  } catch (error) {
    console.error('❌ Modrinth API proxy error:', error);
    throw new Error(`Modrinth API request failed: ${error}`);
  }
}