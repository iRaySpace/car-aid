import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file, so the simulator opens with a double-click and copies to a phone.
export default defineConfig({ plugins: [viteSingleFile()] });
