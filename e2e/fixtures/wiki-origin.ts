import { developmentPort } from '@daoyuan/config/development-ports';

/** Where a run's own Wiki listens: the built Worker always on 3000, a development server on its shifted port. */
export const wikiPort = process.env.DAOYUAN_E2E_BUILT_WIKI === 'true' ? 3000 : developmentPort('wiki', process.env);
export const wikiOrigin = `http://127.0.0.1:${wikiPort}`;
