import { beforeEach, describe, expect, it } from 'vitest';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { BEACONS } from '../life/atmosphere';
import { lookAt } from '../render/look';
import { lengthOf } from '../render/pipelines';
import { beaconsIn } from '../render/scene-lights';
import { createCamera, WORLD } from './camera';
import { createNames } from './names';

const SIZE = { width: 1440, height: 900 };

describe('createNames', () => {
  let stage: HTMLElement;
  beforeEach(() => {
    stage = document.createElement('div');
    const button = (key: 'land' | 'mark', id: string) => {
      const made = document.createElement('button');
      made.dataset[key] = id;
      made.setAttribute('aria-pressed', String(id === 'kunlun'));
      return made;
    };
    stage.append(...LANDS.map(({ id }) => button('land', id)), ...PLACES.map(({ id }) => button('mark', id)));
  });

  /** The names of a view at so many CSS pixels per 亿里, and how many lights the painting has in it. */
  function seenAt(scale: number, painted = true) {
    const camera = createCamera(2);
    camera.resize(SIZE);
    camera.flyTo(WORLD, 0);
    camera.zoom(scale / camera.view.scale, undefined, undefined, false);
    const names = createNames(stage, camera);
    names.place(1000, 0, 0, painted);
    const rows = beaconsIn({ look: lookAt(camera.view, { ...SIZE, ratio: 2 }), clock: 0, marked: names.marked }, () => 0);
    return { marksStepBack: stage.hasAttribute('data-lights'), lights: rows.length / lengthOf('beacon') };
  }

  it.each([0.1, 0.2, 0.255])('leaves the places to their lights at %f, all but the chosen one', (scale) => {
    expect(seenAt(scale)).toEqual({ marksStepBack: true, lights: BEACONS.length - 1 });
  });

  it.each([0.265, 0.4, 1])('marks every place at %f, where no light is left', (scale) => {
    expect(seenAt(scale)).toEqual({ marksStepBack: false, lights: 0 });
  });

  it('marks the places from afar as well where there is no painting to light them', () => {
    expect(seenAt(0.1, false).marksStepBack).toBe(false);
  });
});
