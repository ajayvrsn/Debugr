import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const allowed = ['client', 'shared', 'node_modules'].map((directory) => path.join(root, directory));
const inside = (parent: string, id: string) => {
  const relative = path.relative(parent, id);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

function browserBoundary(): Plugin {
  return {
    name: 'debugr-browser-boundary',
    enforce: 'pre',
    load(id) {
      const file = path.normalize(id.split('?')[0]);
      if (
        path.isAbsolute(file) &&
        inside(root, file) &&
        file !== path.join(root, 'index.html') &&
        !allowed.some((directory) => inside(directory, file))
      )
        this.error('Browser modules may import only client, shared or package files.');
    },
  };
}

export default defineConfig({
  plugins: [browserBoundary(), react(), tailwindcss()],
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    fs: { allow: [...allowed, path.join(root, 'index.html')] },
  },
});
