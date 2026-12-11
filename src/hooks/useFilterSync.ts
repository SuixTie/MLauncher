import { useEffect } from "react";
import { useStore } from "../store";

export function useFilterSync(
  setSort: (s: any) => void,
  setFacets: (f: string[][]) => void,
  type: "mod" | "resourcepack" | "shader" | "modpack" = "mod",
) {
  const filterState = useStore((s) => s.filterState);

  useEffect(() => {
    const facets: string[][] = [];

    if (filterState.versions.length > 0) {
      facets.push(filterState.versions.map((v) => `versions:${v}`));
    }

    // Loaders применяем только для модов и модпаков
    // Каждый лоадер в отдельном массиве = мод должен поддерживать ВСЕ выбранные лоадеры (AND)
    if ((type === "mod" || type === "modpack") && filterState.loaders.length > 0) {
      filterState.loaders.forEach((l) => {
        facets.push([`categories:${l}`]);
      });
    }

    // For shaders, cats are performance filter (client-side only), not sent to API
    if (type !== "shader" && filterState.cats.length > 0) {
      facets.push(filterState.cats.map((c) => `categories:${c}`));
    }

    setSort(filterState.sort);
    setFacets(facets);
  }, [filterState]);
}
