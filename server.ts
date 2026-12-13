import fs from 'fs';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { apiRouter } from './server/routes/api.ts';
import { db } from './server/db.ts';
import { attachRealtimeWebSocket } from './server/realtime.ts';
import {
  BRAND_ASSET_FILENAMES,
  getDynamicManifest,
  resolveBrandAssetFile,
  getCompanyLogoHash,
  renderCompanyBrandIcon,
  type BrandAssetFilename,
} from './server/brandAssets.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getCliArgValue(flagName: string): string | undefined {
  const args = process.argv.slice(2);
  const prefix = `--${flagName}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length).trim() || undefined;
    }
    if (arg === `--${flagName}` && i + 1 < args.length) {
      return args[i + 1]?.trim() || undefined;
    }
  }
  return undefined;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  attachRealtimeWebSocket(httpServer);
  const cliPortRaw = getCliArgValue('port');
  const cliPort = cliPortRaw && !isNaN(Number(cliPortRaw)) ? Number(cliPortRaw) : undefined;
  const cliHost = getCliArgValue('host');
  const distPath = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
  const isDevContainer =
    process.env.NODE_ENV === 'development' || Boolean(process.env.DEFAULT_APP_PORT);
  const isProduction =
    process.env.NODE_ENV === 'production' || (!isDevContainer && hasBuiltDist);
  const PORT = cliPort ?? (isProduction ? Number(process.env.PORT) || 3000 : 3000);
  const HOST = cliHost || '0.0.0.0';

  const quickSqlSync = () =>
    Promise.race([
      db.ensureSqlSynced().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);

  // JSON Body Parser with 50MB limit for high-res logo and image uploads
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Health check responds immediately even while Vite warms up
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Explicitly serve /sw.js with dynamic brand version so SW updates propagate automatically
  app.get('/sw.js', async (_req, res) => {
    await quickSqlSync();
    const version = db.getBrandAssetVersion();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const swPath = path.resolve(__dirname, 'public', 'sw.js');
    try {
      const raw = fs.readFileSync(swPath, 'utf-8');
      const injected = raw
        .replace(/__BRAND_ASSET_VERSION__/g, String(version))
        .replace(/__CACHE_NAME__/g, `toms-pwa-v6-${version}`);
      res.send(injected);
    } catch {
      res.sendFile(swPath);
    }
  });

  // Explicitly serve dynamic manifest with current brand asset version (?v=...) and optional company portal (?company=slug)
  app.get(['/manifest.json', '/manifest.webmanifest'], async (req, res) => {
    await quickSqlSync();
    const version = db.getBrandAssetVersion();
    const baseManifest = getDynamicManifest(version);
    const rawCompany = typeof req.query.company === 'string' ? req.query.company.trim() : '';

    if (rawCompany) {
      const lower = rawCompany.toLowerCase();
      const upper = rawCompany.toUpperCase();
      const demoCfg = db.getDemoPortalConfig();
      const demoSlug = (demoCfg.demoSlug || 'transport-org').toLowerCase();
      let matchedCompany = db
        .getCompanies()
        .find(
          (c) =>
            c.slug?.toLowerCase() === lower ||
            c.id === rawCompany ||
            c.companyCode?.toUpperCase() === upper
        );
      if (!matchedCompany && demoCfg.enabled && (lower === demoSlug || lower === 'transport-org')) {
        matchedCompany = db.ensureDemoCompanySeeded(lower);
      }
      if (matchedCompany) {
        const portalSlug = matchedCompany.slug || matchedCompany.id;
        baseManifest.name = matchedCompany.name;
        baseManifest.short_name = matchedCompany.name.slice(0, 20);
        baseManifest.description = `${matchedCompany.name} — Transport Organization Management System`;
        baseManifest.id = `/?company=${encodeURIComponent(portalSlug)}`;
        baseManifest.start_url = `/?company=${encodeURIComponent(portalSlug)}`;

        if (matchedCompany.logoUrl && matchedCompany.logoUrl.startsWith('data:image/')) {
          const logoVer = encodeURIComponent(getCompanyLogoHash(matchedCompany.logoUrl) || String(version));
          const cId = encodeURIComponent(matchedCompany.id);
          baseManifest.icons = [
            {
              src: `/company-icon/${cId}/pwa-192x192.png?v=${logoVer}`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `/company-icon/${cId}/pwa-512x512.png?v=${logoVer}`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `/company-icon/${cId}/pwa-maskable-512x512.png?v=${logoVer}`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ];
        }
      }
    }

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(baseManifest);
  });

  // Serve per-company isolated icons/favicons/PWA icons derived from that company's logoUrl
  app.get('/company-icon/:companyId/:filename', async (req, res, next) => {
    await db.ensureSqlSynced().catch(() => {});
    const filename = req.params.filename as BrandAssetFilename;
    if (!(BRAND_ASSET_FILENAMES as readonly string[]).includes(filename)) {
      return next();
    }

    const companyKey = decodeURIComponent(req.params.companyId || '').trim();
    const company = db
      .getCompanies()
      .find(
        (c) =>
          c.id === companyKey ||
          c.slug?.toLowerCase() === companyKey.toLowerCase()
      );

    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    if (filename.endsWith('.ico')) {
      res.setHeader('Content-Type', 'image/x-icon');
    } else if (filename.endsWith('.jpg')) {
      res.setHeader('Content-Type', 'image/jpeg');
    } else {
      res.setHeader('Content-Type', 'image/png');
    }

    if (company?.logoUrl && company.logoUrl.startsWith('data:image/')) {
      try {
        const iconBuffer = await renderCompanyBrandIcon(company.logoUrl, filename);
        if (iconBuffer) {
          return res.send(iconBuffer);
        }
      } catch {
        // Fallback to default brand icon below
      }
    }

    const fallbackFile = resolveBrandAssetFile(filename);
    if (!fs.existsSync(fallbackFile)) {
      return next();
    }
    return res.sendFile(fallbackFile);
  });

  // Serve brand icons/favicons/logos with instant revalidation (supports live uploaded icons)
  const assetRoutes = BRAND_ASSET_FILENAMES.map((f) => `/${f}`);
  app.get(assetRoutes, async (req, res, next) => {
    await db.ensureSqlSynced().catch(() => {});
    const filename = req.path.replace(/^\//, '') as BrandAssetFilename;
    const filePath = resolveBrandAssetFile(filename);
    if (!fs.existsSync(filePath)) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    if (filename.endsWith('.ico')) {
      res.setHeader('Content-Type', 'image/x-icon');
    } else if (filename.endsWith('.jpg')) {
      res.setHeader('Content-Type', 'image/jpeg');
    } else if (filename.endsWith('.png')) {
      res.setHeader('Content-Type', 'image/png');
    }
    return res.sendFile(filePath);
  });

  // Serve static assets from public (manifest, icons, etc.)
  app.use(express.static(path.resolve(__dirname, 'public')));

  // API Routes
  app.use('/api', apiRouter);

  if (!isProduction) {
    // Development mode: Mount Vite dev server middleware asynchronously so HTTP listener binds port immediately
    const vitePromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      return createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        },
        appType: 'spa',
      });
    })();

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    // Production mode: Serve built client assets
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
      }
      return res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  httpServer.on('error', (err) => {
    console.error(`ZB SYSTEM HTTP server error on ${HOST}:${PORT}:`, err);
    process.exit(1);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`🚌 ZB SYSTEM Server running on http://${HOST}:${PORT}`);
    // Warm up SQL snapshot sync in background without blocking container startup probe
    void db.ensureSqlSynced().catch(() => {});
  });

  const gracefulShutdown = () => {
    httpServer.close(() => {
      db.flushToSql()
        .catch(() => {})
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ZB SYSTEM server:', err);
  process.exit(1);
});
