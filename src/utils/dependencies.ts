// Утилиты для работы с зависимостями модов

import { findCompatibleVersion } from './modSearch';
import { invoke } from '@tauri-apps/api/core';

const CDN_API = "https://api.modrinth.com/v2";

// Хелпер: выполняет запрос Modrinth API через Rust-прокси (избегает зависаний в WebView)
async function apiFetch<T>(path: string): Promise<T | null> {
  const fullUrl = `${CDN_API}${path}`;
  try {
    const jsonStr = await invoke<string>('fetch_modrinth_api', { url: fullUrl });
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    console.error(`❌ dependencies apiFetch failed for ${fullUrl}:`, err);
    return null;
  }
}

export interface DependencyInfo {
  project_id: string;
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
  version_id?: string;
}

export interface ModDependency {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon_url?: string;
  loaders: string[];
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
  isAlreadyInstalled: boolean;
}

// Получить зависимости конкретной версии мода
export async function getVersionDependencies(versionId: string): Promise<DependencyInfo[]> {
  try {
    const versionData = await apiFetch<any>(`/version/${versionId}`);
    if (!versionData) return [];
    return versionData.dependencies || [];
  } catch (err) {
    console.error('Failed to fetch version dependencies:', err);
    return [];
  }
}

// Получить информацию о зависимостях проекта
export async function getProjectDependencies(projectId: string, instanceLoader?: string, instanceVersion?: string): Promise<ModDependency[]> {
  try {
    console.log(`🔗 Fetching dependencies for project: ${projectId}`);
    
    // Получаем список версий проекта через Rust-прокси
    const versions = await apiFetch<any[]>(`/project/${projectId}/version`);
    if (!versions || versions.length === 0) return [];
    
    // Находим совместимую версию
    const compatibleVersion = findCompatibleVersion(versions, instanceLoader, instanceVersion);
    if (!compatibleVersion) {
      console.warn(`No compatible version found for ${projectId}`);
      return [];
    }
    
    console.log(`📦 Using version ${compatibleVersion.version_number} for dependencies`);
    
    // Получаем зависимости этой версии
    const dependencies = compatibleVersion.dependencies || [];
    console.log(`🔗 Found ${dependencies.length} dependencies`);
    
    if (dependencies.length === 0) return [];
    
    // Получаем информацию о каждой зависимости
    const dependencyProjects = await Promise.all(
      dependencies
        .filter((dep: DependencyInfo) => dep.dependency_type === 'required') // Только обязательные зависимости
        .map(async (dep: DependencyInfo) => {
          try {
            const projectData = await apiFetch<any>(`/project/${dep.project_id}`);
            if (!projectData) return null;
            
            return {
              id: projectData.id,
              name: projectData.title,
              slug: projectData.slug,
              description: projectData.description,
              icon_url: projectData.icon_url,
              loaders: projectData.loaders || [],
              dependency_type: dep.dependency_type,
              isAlreadyInstalled: false // Будет обновлено позже
            } as ModDependency;
          } catch (err) {
            console.error(`Failed to fetch dependency project ${dep.project_id}:`, err);
            return null;
          }
        })
    );
    
    return dependencyProjects.filter(dep => dep !== null) as ModDependency[];
  } catch (err) {
    console.error('Failed to fetch project dependencies:', err);
    return [];
  }
}

// Проверить, какие зависимости уже установлены
export function checkInstalledDependencies(dependencies: ModDependency[], installedMods: any[]): ModDependency[] {
  return dependencies.map(dep => ({
    ...dep,
    isAlreadyInstalled: installedMods.some(mod => 
      mod.id === dep.id || 
      mod.name.toLowerCase() === dep.name.toLowerCase() ||
      (dep.slug && mod.id === dep.slug)
    )
  }));
}

// Получить список зависимостей для установки
export function getDependenciesToInstall(dependencies: ModDependency[]): ModDependency[] {
  return dependencies.filter(dep => 
    dep.dependency_type === 'required' && 
    !dep.isAlreadyInstalled
  );
}

// Известные зависимости для популярных модов (fallback если API не работает)
export const KNOWN_DEPENDENCIES: Record<string, string[]> = {
  'iris': ['sodium'], // Iris требует Sodium
  'complementary-shaders': ['iris'], // Complementary Shaders требует Iris
  'bsl-shaders': ['iris'], // BSL Shaders требует Iris
  'sildurs-enhanced-default': ['iris'], // Sildur's Shaders требует Iris
  'continuum-shaders': ['iris'], // Continuum Shaders требует Iris
  'kuda-shaders': ['iris'], // Kuda Shaders требует Iris
  'chocapic13-shaders': ['iris'], // Chocapic13 Shaders требует Iris
  'seus-renewed': ['iris'], // SEUS Renewed требует Iris
  'indium': ['sodium'], // Indium требует Sodium для совместимости с Fabric Rendering API
  'reeses-sodium-options': ['sodium'], // Reese's Sodium Options требует Sodium
  'sodium-extra': ['sodium'], // Sodium Extra требует Sodium
  'lithium': [], // Lithium работает независимо
  'phosphor': [], // Phosphor работает независимо (но может конфликтовать с Starlight)
  'starlight': [], // Starlight работает независимо
};

// Получить известные зависимости для мода
export function getKnownDependencies(modId: string, modSlug?: string): string[] {
  const dependencies = KNOWN_DEPENDENCIES[modId.toLowerCase()] || 
                      KNOWN_DEPENDENCIES[modSlug?.toLowerCase() || ''] || 
                      [];
  
  console.log(`📚 Known dependencies for ${modId}:`, dependencies);
  return dependencies;
}
