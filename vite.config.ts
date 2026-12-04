import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {readFileSync} from 'fs';

const pacote = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')) as {version: string};

// Versão mostrada na tela: número do package.json + data do build.
const DATA_BUILD = new Date().toLocaleDateString('pt-BR', {timeZone: 'America/Belem'});

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSAO__: JSON.stringify(pacote.version),
      __APP_BUILD__: JSON.stringify(DATA_BUILD),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // `injectManifest` (em vez do `generateSW` padrão) porque o Service
        // Worker precisa de um listener de `push` customizado pras
        // notificações push (VAPID) — não dá pra fazer isso com o SW
        // 100% auto-gerado. `src/sw.ts` chama `precacheAndRoute` na mão,
        // preservando o mesmo comportamento de pré-cache de antes.
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        injectManifest: {
          // Só o app shell (JS/CSS/ícones) é pré-cacheado, pra abrir rápido
          // e ser instalável — dados (Firestore/API) continuam sempre
          // buscados da rede, sem cache offline, pra nunca mostrar
          // processos/contratos desatualizados.
          globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
          // logo-qcg.png é usado só na tela pública/login (não é crítico
          // pra abrir o app offline) e passa do limite padrão de 2 MiB —
          // fica de fora do pré-cache do service worker, só carregado
          // normalmente pela rede quando a tela que o usa é aberta.
          globIgnores: ['**/logo-qcg.png'],
          // O pacote principal (inclui o cache local do Firestore) passa de 2 MiB (limite padrão do
          // plugin, que faz o build falhar). 3 MiB dá folga; o site já baixa esse arquivo de qualquer forma.
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        },
        manifest: {
          name: 'Controle de Processos — CBMPA',
          short_name: 'Controle de Processos',
          description: 'Sistema de Controle de Processos do Corpo de Bombeiros Militar do Pará',
          lang: 'pt-BR',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#f9fafb',
          theme_color: '#7f1d1d',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
