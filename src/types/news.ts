export interface MinecraftArticle {
  title: string;
  url: string;
  image_url?: string;
  description?: string;
  date?: string;
  category?: 'snapshot' | 'release' | 'news';
}

export async function fetchMinecraftNews(): Promise<MinecraftArticle[]> {
  try {
    const response = await fetch('https://launchercontent.mojang.com/v2/news.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const data = await response.json();
    const entries: any[] = data?.entries ?? data?.articles ?? [];
    
    if (!entries.length) throw new Error('No news entries found');
    
    return entries.slice(0, 20).map((e: any) => {
      // Extract image URL
      const img =
        e.playPageImage?.url ||
        e.newsPageImage?.url ||
        e.thumbnail?.url ||
        e.thumbnail ||
        e.image?.url ||
        e.image ||
        e.imageURL ||
        e.imageUrl ||
        '';
      
      const image_url = img && !img.startsWith('http')
        ? `https://launchercontent.mojang.com${img}`
        : img;
      
      // Extract URL — поле называется readMoreLink, не readMoreUrl
      const rawUrl = e.readMoreLink ?? e.articleUrl ?? e.url ?? e.readMoreUrl ?? '';
      const url = rawUrl
        ? (rawUrl.startsWith('http') ? rawUrl : `https://www.minecraft.net${rawUrl}`)
        : 'https://www.minecraft.net/en-us/articles';
      
      // Determine category
      const title = e.title ?? e.subHeader ?? '';
      const category = title.toLowerCase().includes('snapshot')
        ? 'snapshot'
        : title.toLowerCase().includes('release')
        ? 'release'
        : 'news';
      
      // Format date
      const date = e.date
        ? new Date(e.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : undefined;
      
      return {
        title,
        url,
        image_url: image_url || undefined,
        description: e.text ?? undefined,
        date,
        category,
      };
    });
  } catch (error) {
    console.error('Failed to fetch Minecraft news:', error);
    throw error;
  }
}