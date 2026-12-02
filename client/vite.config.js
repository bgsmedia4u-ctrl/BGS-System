import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

function cspSafeVendorPlugin() {
  return {
    name: 'csp-safe-vendor',
    transform(code, id) {
      if (!id.includes('pdfmake') && !id.includes('decimal.js-light')) {
        return null;
      }
      if (!code.includes('Function(')) {
        return null;
      }

      let updated = code
        .replace(/Function\((['"])return this\1\)\(\)/g, 'globalThis')
        .replace(
          /Function\('binder',\s*'return function \('\s*\+\s*joiny\(boundArgs,\s*','\)\s*\+\s*'\)\{\s*return binder\.apply\(this,arguments\);\s*\}'\)\(binder\)/g,
          '(function (b) { return function () { return b.apply(this, arguments); }; })(binder)'
        );

      if (updated === code) {
        return null;
      }

      return { code: updated, map: null };
    }
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    cspSafeVendorPlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'logo.png'],
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 5000000
      },
      manifest: {
        name: 'BGS PU College Sidlaghatta',
        short_name: 'BGS PU College Sidlaghatta',
        description: 'BGS PU College Sidlaghatta — Institutional & Teachers Portal',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'logo.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'logo.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    })
  ],
  build: {
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter(
          (dep) =>
            !dep.includes('vendor-recharts') &&
            !dep.includes('vendor-motion') &&
            !dep.includes('pdfmake') &&
            !dep.includes('vfs_fonts') &&
            !dep.includes('xlsx')
        )
    },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-recharts', test: /node_modules[\\/]recharts/ },
            { name: 'vendor-motion', test: /node_modules[\\/]framer-motion/ },
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase/ },
            { name: 'vendor-icons', test: /node_modules[\\/]lucide-react/ },
          ]
        }
      }
    }
  },
  server: {
    port: 5173
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js'
  }
})
