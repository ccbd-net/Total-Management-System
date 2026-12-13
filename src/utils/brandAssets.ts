import { useState, useEffect } from 'react';

const STORAGE_KEY = 'vms_brand_version';
const DEFAULT_VERSION = '2026112701';
const BRAND_EVENT = 'vms-brand-updated';

let currentVersion: string = (() => {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(STORAGE_KEY) || DEFAULT_VERSION;
    }
  } catch {}
  return DEFAULT_VERSION;
})();

export interface ActivePortalBrand {
  id?: string;
  slug?: string;
  name?: string;
  logoUrl?: string;
  isDemo: boolean;
}

let initialized = false;
let activePortalSlug: string | null = null;
let activeCompanyBrand: { id: string; logoVersion: string } | null = null;
let activePortalBrandInfo: ActivePortalBrand | null = null;

function computeQuickHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

function buildManifestHref(
  version: string = currentVersion,
  slug: string | null = activePortalSlug,
  companyBrand: { id: string; logoVersion: string } | null = activeCompanyBrand
): string {
  const params = new URLSearchParams();
  if (slug && slug.trim()) {
    params.set('company', slug.trim());
  }
  params.set('v', version);
  if (companyBrand?.logoVersion) {
    params.set('lv', companyBrand.logoVersion);
  }
  return `/manifest.json?${params.toString()}`;
}

function applyIconsToDom(version: string = currentVersion): void {
  if (typeof document === 'undefined') return;

  const v = encodeURIComponent(version);
  const updateHref = (selector: string, fullHref: string) => {
    document.querySelectorAll<HTMLLinkElement>(selector).forEach((el) => {
      el.href = fullHref;
    });
  };

  if (activeCompanyBrand) {
    const cId = encodeURIComponent(activeCompanyBrand.id);
    const lv = encodeURIComponent(activeCompanyBrand.logoVersion);
    updateHref(
      'link[rel="icon"][type="image/x-icon"], link[rel="shortcut icon"]',
      `/company-icon/${cId}/favicon.ico?v=${lv}`
    );
    updateHref('link[rel="icon"][type="image/png"]', `/company-icon/${cId}/favicon.png?v=${lv}`);
    updateHref('link[rel="apple-touch-icon"]', `/company-icon/${cId}/apple-touch-icon.png?v=${lv}`);

    const ogImg = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImg) {
      ogImg.content = `/company-icon/${cId}/logo.png?v=${lv}`;
    }
  } else {
    updateHref('link[rel="icon"][type="image/x-icon"], link[rel="shortcut icon"]', `/favicon.ico?v=${v}`);
    updateHref('link[rel="icon"][type="image/png"]', `/favicon.png?v=${v}`);
    updateHref('link[rel="apple-touch-icon"]', `/apple-touch-icon.png?v=${v}`);

    const ogImg = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImg) {
      ogImg.content = `/logo.png?v=${v}`;
    }
  }

  const brandName = activePortalBrandInfo?.name?.trim();
  const resolvedTitle = brandName || 'Transport Organization Management System';
  const resolvedShortTitle = brandName ? brandName.slice(0, 20) : 'Transport Org';
  document.title = resolvedTitle;
  const appNameMeta = document.querySelector<HTMLMetaElement>('meta[name="application-name"]');
  if (appNameMeta) appNameMeta.content = resolvedTitle;
  const appleTitleMeta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (appleTitleMeta) appleTitleMeta.content = resolvedShortTitle;
}

export function setManifestCompanyPortal(slug?: string | null): void {
  activePortalSlug = slug && slug.trim() ? slug.trim() : null;
  if (!activePortalSlug) {
    activePortalBrandInfo = null;
  }
  if (typeof document !== 'undefined') {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = buildManifestHref(currentVersion, activePortalSlug, activeCompanyBrand);
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { version: currentVersion } }));
  }
}

export function setCompanyPortalBrand(
  company?: { id?: string; slug?: string; name?: string; logoUrl?: string } | null
): void {
  const slug = company?.slug && company.slug.trim() ? company.slug.trim() : null;
  activePortalSlug = slug;
  if (company?.id && company.logoUrl && company.logoUrl.startsWith('data:image/')) {
    activeCompanyBrand = {
      id: company.id,
      logoVersion: computeQuickHash(company.logoUrl),
    };
  } else {
    activeCompanyBrand = null;
  }

  if (company && (slug || company.id || company.name)) {
    const checkSlug = (slug || '').toLowerCase();
    const checkName = company.name || '';
    activePortalBrandInfo = {
      id: company.id,
      slug: slug || undefined,
      name: company.name || undefined,
      logoUrl: company.logoUrl,
      isDemo: checkSlug === 'transport-org' || checkName.includes('ডেমো'),
    };
  } else {
    activePortalBrandInfo = null;
  }

  applyIconsToDom(currentVersion);
  if (typeof document !== 'undefined') {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = buildManifestHref(currentVersion, activePortalSlug, activeCompanyBrand);
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { version: currentVersion } }));
  }
}

export function getActivePortalBrand(): ActivePortalBrand | null {
  return activePortalBrandInfo;
}

export function getCompanyIconUrl(
  companyId: string,
  filename:
    | 'logo.png'
    | 'favicon.png'
    | 'favicon.ico'
    | 'apple-touch-icon.png'
    | 'pwa-192x192.png'
    | 'pwa-512x512.png'
    | 'pwa-maskable-512x512.png',
  logoUrl?: string
): string {
  const lv = logoUrl ? computeQuickHash(logoUrl) : currentVersion;
  return `/company-icon/${encodeURIComponent(companyId)}/${filename}?v=${encodeURIComponent(lv)}`;
}

export function getCurrentBrandVersion(): string {
  return currentVersion;
}

export function getBrandLogoUrl(version: string = currentVersion): string {
  return `/logo.png?v=${encodeURIComponent(version)}`;
}

export function resolveCompanyPrintLogoUrl(
  company?: { id?: string; logoUrl?: string } | null
): string {
  if (company?.logoUrl && company.logoUrl.startsWith('data:image/')) {
    return company.logoUrl;
  }
  if (company?.id) {
    return getCompanyIconUrl(company.id, 'logo.png', company.logoUrl);
  }
  return getBrandLogoUrl();
}

export function getBrandMaskableUrl(version: string = currentVersion): string {
  return `/pwa-maskable-512x512.png?v=${encodeURIComponent(version)}`;
}

export function applyBrandVersionToDocument(version: string | number): void {
  const next = String(version || DEFAULT_VERSION);
  const changed = next !== currentVersion;
  currentVersion = next;

  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}

  if (typeof document !== 'undefined') {
    applyIconsToDom(next);

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink && (changed || activePortalSlug)) {
      manifestLink.href = buildManifestHref(next, activePortalSlug, activeCompanyBrand);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: { version: next } }));
  }
}

async function purgeStaleIconCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames.map(async (name) => {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        await Promise.all(
          requests
            .filter((req) => {
              const p = new URL(req.url).pathname;
              return (
                p === '/manifest.json' ||
                p === '/manifest.webmanifest' ||
                p === '/favicon.ico' ||
                p === '/favicon.png' ||
                p === '/logo.png' ||
                p === '/logo.jpg' ||
                p === '/apple-touch-icon.png' ||
                p.startsWith('/pwa-')
              );
            })
            .map((req) => cache.delete(req))
        );
      })
    );
  } catch {
    // ignore cache purge errors
  }
}

export async function triggerServiceWorkerUpdate(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg) {
      await reg.update();
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }
  } catch {
    // ignore sw update errors
  }
}

export async function syncBrandAssetsFromServer(forceSwUpdate: boolean = false): Promise<string> {
  try {
    const res = await fetch(`/api/brand/meta?_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return currentVersion;
    const data = await res.json();
    if (data?.version) {
      const next = String(data.version);
      const changed = next !== currentVersion;
      applyBrandVersionToDocument(next);
      if (changed || forceSwUpdate) {
        await purgeStaleIconCaches();
        await triggerServiceWorkerUpdate();
      }
      return next;
    }
  } catch {
    // Offline fallback keeps cached version
  }
  return currentVersion;
}

export function initBrandAssetSync(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  applyBrandVersionToDocument(currentVersion);
  syncBrandAssetsFromServer(false).catch(() => {});

  const onResume = () => {
    if (document.visibilityState === 'visible') {
      syncBrandAssetsFromServer(false).catch(() => {});
    }
  };

  window.addEventListener('focus', onResume);
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('online', () => {
    syncBrandAssetsFromServer(true).catch(() => {});
  });

  // Periodic background check so connected mobile devices pick up newly uploaded icons together
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      syncBrandAssetsFromServer(false).catch(() => {});
    }
  }, 60000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'VMS_SW_ACTIVATED' && event.data?.version) {
        applyBrandVersionToDocument(String(event.data.version));
      }
    });
  }
}

export function useBrandLogoUrl(): string {
  const [version, setVersion] = useState<string>(currentVersion);

  useEffect(() => {
    const handler = (e: Event) => {
      const next = (e as CustomEvent<{ version?: string }>).detail?.version || currentVersion;
      setVersion(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        applyBrandVersionToDocument(e.newValue);
      }
    };
    window.addEventListener(BRAND_EVENT, handler);
    window.addEventListener('storage', onStorage);
    setVersion(currentVersion);
    return () => {
      window.removeEventListener(BRAND_EVENT, handler);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return getBrandLogoUrl(version);
}

export function useActivePortalBrand(): ActivePortalBrand | null {
  const [brand, setBrand] = useState<ActivePortalBrand | null>(() => activePortalBrandInfo);

  useEffect(() => {
    const handler = () => {
      setBrand(activePortalBrandInfo ? { ...activePortalBrandInfo } : null);
    };
    window.addEventListener(BRAND_EVENT, handler);
    setBrand(activePortalBrandInfo ? { ...activePortalBrandInfo } : null);
    return () => {
      window.removeEventListener(BRAND_EVENT, handler);
    };
  }, []);

  return brand;
}
