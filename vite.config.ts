import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {copyFile, rename} from 'node:fs/promises';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'animoro-live-route',
        configureServer(server) {
          server.middlewares.use((request, _response, next) => {
            const pathname = (request.url || '').split('?')[0];
            if (pathname === '/live' || pathname.startsWith('/live/')) request.url = '/live.html';
            if (pathname === '/manhwa' || pathname === '/manhwa/') request.url = '/manhwa.html';
            if (pathname === '/about') request.url = '/about.html';
            if (pathname === '/contact') request.url = '/contact.html';
            if (pathname === '/privacy') request.url = '/privacy.html';
            if (pathname === '/editorial-policy') request.url = '/editorial-policy.html';
            if (pathname === '/copyright') request.url = '/copyright.html';
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((request, _response, next) => {
            const pathname = (request.url || '').split('?')[0];
            if (pathname === '/live' || pathname.startsWith('/live/')) request.url = '/live.html';
            if (pathname === '/manhwa' || pathname === '/manhwa/') request.url = '/manhwa.html';
            if (pathname === '/about') request.url = '/about.html';
            if (pathname === '/contact') request.url = '/contact.html';
            if (pathname === '/privacy') request.url = '/privacy.html';
            if (pathname === '/editorial-policy') request.url = '/editorial-policy.html';
            if (pathname === '/copyright') request.url = '/copyright.html';
            next();
          });
        },
      },
      {
        name: 'animoro-festival-theme',
        transformIndexHtml: {
          order: 'post',
          handler(html, context) {
            if (/\/(?:404|admin|admin-login|admin-post-editor)\.html$/.test(context.path)) return html;
            return {
              html,
              tags: [
                {
                  tag: 'link',
                  attrs: { rel: 'stylesheet', href: '/css/festival-theme.css' },
                  injectTo: 'head',
                },
                {
                  tag: 'script',
                  attrs: { src: '/js/festival-theme.js', defer: true },
                  injectTo: 'body',
                },
              ],
            };
          },
        },
      },
      {
        name: 'animoro-card-snow',
        transformIndexHtml: {
          order: 'pre',
          handler(html, context) {
            if (/\/(?:404|admin|admin-login|admin-post-editor)\.html$/.test(context.path)) return html;
            return {
              html,
              tags: [
                {
                  tag: 'link',
                  attrs: { rel: 'stylesheet', href: '/css/card-snow.css' },
                  injectTo: 'head',
                },
                {
                  tag: 'script',
                  attrs: { type: 'module', src: '/js/card-snow.js' },
                  injectTo: 'body',
                },
              ],
            };
          },
        },
      },
      {
        name: 'copy-published-anime-fallback',
        async writeBundle(options) {
          const outputDirectory = path.resolve(__dirname, options.dir || 'dist');
          await copyFile(
            path.resolve(__dirname, 'anime.json'),
            path.join(outputDirectory, 'anime.json'),
          );
        },
      },
      {
        name: 'rename-seo-category-template',
        async writeBundle(options) {
          const outputDirectory = path.resolve(__dirname, options.dir || 'dist');
          await rename(
            path.join(outputDirectory, 'category.html'),
            path.join(outputDirectory, 'category-template.html'),
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          notFound: path.resolve(__dirname, '404.html'),
          login: path.resolve(__dirname, 'login.html'),
          register: path.resolve(__dirname, 'register.html'),
          account: path.resolve(__dirname, 'account.html'),
          blogs: path.resolve(__dirname, 'blogs.html'),
          blog: path.resolve(__dirname, 'blog.html'),
          author: path.resolve(__dirname, 'author.html'),
          anime: path.resolve(__dirname, 'anime.html'),
          manhwa: path.resolve(__dirname, 'manhwa.html'),
          'upcoming-anime': path.resolve(__dirname, 'upcoming-anime.html'),
          'my-list': path.resolve(__dirname, 'my-list.html'),
          'anime-calendar': path.resolve(__dirname, 'anime-calendar.html'),
          category: path.resolve(__dirname, 'category.html'),
          search: path.resolve(__dirname, 'search.html'),
          about: path.resolve(__dirname, 'about.html'),
          contact: path.resolve(__dirname, 'contact.html'),
          privacy: path.resolve(__dirname, 'privacy.html'),
          terms: path.resolve(__dirname, 'terms.html'),
          'editorial-policy': path.resolve(__dirname, 'editorial-policy.html'),
          copyright: path.resolve(__dirname, 'copyright.html'),
          discover: path.resolve(__dirname, 'discover.html'),
          genres: path.resolve(__dirname, 'genres.html'),
          genre: path.resolve(__dirname, 'genre.html'),
          recommendations: path.resolve(__dirname, 'recommendations.html'),
          schedule: path.resolve(__dirname, 'schedule.html'),
          news: path.resolve(__dirname, 'news.html'),
          live: path.resolve(__dirname, 'live.html'),
          'admin-login': path.resolve(__dirname, 'admin-login.html'),
          admin: path.resolve(__dirname, 'admin.html'),
          'admin-post-editor': path.resolve(__dirname, 'admin-post-editor.html'),
        },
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
