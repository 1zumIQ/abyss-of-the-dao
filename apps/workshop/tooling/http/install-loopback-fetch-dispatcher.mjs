import {
  Agent,
  Dispatcher,
  setGlobalDispatcher,
} from 'undici';

const fixtureOriginInput = new URL(import.meta.url).searchParams.get('origin');
const targetOriginInputs = new URL(import.meta.url).searchParams.getAll('target');
const fixtureOrigin = new URL(fixtureOriginInput ?? 'invalid:');
if (
  fixtureOrigin.protocol !== 'http:'
  || (fixtureOrigin.hostname !== '127.0.0.1'
    && fixtureOrigin.hostname !== 'localhost')
  || fixtureOrigin.pathname !== '/'
  || fixtureOrigin.username !== ''
  || fixtureOrigin.password !== ''
) {
  throw new TypeError('HTTP semantics dispatcher requires a loopback origin');
}
const targetOrigins = new Set(targetOriginInputs.map((input) => {
  const target = new URL(input);
  if (
    target.protocol !== 'https:'
    || target.pathname !== '/'
    || target.search !== ''
    || target.hash !== ''
    || target.username !== ''
    || target.password !== ''
  ) {
    throw new TypeError('HTTP semantics dispatcher target is invalid');
  }
  return target.origin;
}));
if (targetOrigins.size !== 2) {
  throw new TypeError('HTTP semantics dispatcher requires two target origins');
}

class LoopbackFetchDispatcher extends Dispatcher {
  #agent = new Agent();

  dispatch(options, handler) {
    const target = new URL(String(options.origin));
    if (!targetOrigins.has(target.origin)) {
      throw new TypeError('HTTP semantics dispatcher rejected an unexpected origin');
    }
    return this.#agent.dispatch({
      ...options,
      origin: fixtureOrigin.origin,
    }, handler);
  }

  close(...arguments_) {
    return this.#agent.close(...arguments_);
  }

  destroy(...arguments_) {
    return this.#agent.destroy(...arguments_);
  }
}

setGlobalDispatcher(new LoopbackFetchDispatcher());
