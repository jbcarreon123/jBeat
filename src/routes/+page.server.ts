import { readdirSync, statSync } from 'node:fs';
import path, { join } from 'node:path';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ params }) => {
	return {
		tracks: readdirSync('./static/music', { recursive: true }).filter((v) => {
			let s = statSync(join('./static/music', v.toString().replaceAll('\\', '/')));
			return !s.isDirectory();
		}).map(v => v.toString().replaceAll('\\', '/'))
	};
};