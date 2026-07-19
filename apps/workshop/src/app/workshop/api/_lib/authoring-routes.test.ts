import { describe, expect, it } from '@jest/globals';

import * as createDlcRoute from '../authoring/dlcs/route';
import * as createModRoute from '../authoring/mods/route';
import * as dashboardRoute from '../authoring/dashboard/route';
import * as rejectedRevisionRoute from '../authoring/submissions/[submissionId]/revision/route';
import * as packageRoute from '../authoring/packages/[packageRecordId]/route';
import * as nextVersionRoute from '../authoring/packages/[packageRecordId]/next-version/route';
import * as basicRoute from '../drafts/[draftId]/basic/route';
import * as assetsRoute from '../drafts/[draftId]/assets/route';
import * as editorRoute from '../drafts/[draftId]/editor/route';
import * as diffRoute from '../drafts/[draftId]/diff/route';
import * as entriesRoute from '../drafts/[draftId]/entries/route';
import * as entryRoute from '../drafts/[draftId]/entries/[entryId]/route';
import * as conversionRoute from '../drafts/[draftId]/entries/[entryId]/conversion/route';
import * as portraitVariantsRoute from '../drafts/[draftId]/entries/[entryId]/portrait-variants/route';
import * as portraitVariantRoute from '../drafts/[draftId]/entries/[entryId]/portrait-variants/[variantId]/route';
import * as entryOrderRoute from '../drafts/[draftId]/entry-order/route';
import * as readmeRoute from '../drafts/[draftId]/readme/route';
import * as relationsRoute from '../drafts/[draftId]/relations/route';
import * as resolutionPreviewRoute from '../drafts/[draftId]/resolution-preview/route';
import * as styleOrderRoute from '../drafts/[draftId]/style-order/route';
import * as stylesRoute from '../drafts/[draftId]/styles/route';
import * as styleRoute from '../drafts/[draftId]/styles/[styleName]/route';
import * as validationFindingsRoute from '../drafts/[draftId]/validation-findings/route';

const routes = [
  createDlcRoute,
  createModRoute,
  dashboardRoute,
  rejectedRevisionRoute,
  packageRoute,
  nextVersionRoute,
  basicRoute,
  assetsRoute,
  editorRoute,
  diffRoute,
  entriesRoute,
  entryRoute,
  conversionRoute,
  portraitVariantsRoute,
  portraitVariantRoute,
  entryOrderRoute,
  readmeRoute,
  relationsRoute,
  resolutionPreviewRoute,
  styleOrderRoute,
  stylesRoute,
  styleRoute,
  validationFindingsRoute,
] as const;

describe('Workshop authoring Route Handler wiring', () => {
  it('keeps all authoring routes dynamic on the Node runtime', () => {
    for (const route of routes) {
      expect(route.runtime).toBe('nodejs');
      expect(route.dynamic).toBe('force-dynamic');
    }
  });

  it('exposes only the intended mutation methods', () => {
    expect(createModRoute.POST).toEqual(expect.any(Function));
    expect(createDlcRoute.POST).toEqual(expect.any(Function));
    expect(packageRoute.DELETE).toEqual(expect.any(Function));
    expect(nextVersionRoute.POST).toEqual(expect.any(Function));
    expect(basicRoute.PUT).toEqual(expect.any(Function));
    expect(relationsRoute.PUT).toEqual(expect.any(Function));
    expect(readmeRoute.PUT).toEqual(expect.any(Function));
    expect(stylesRoute.POST).toEqual(expect.any(Function));
    expect(styleRoute.PUT).toEqual(expect.any(Function));
    expect(styleRoute.DELETE).toEqual(expect.any(Function));
    expect(styleOrderRoute.PUT).toEqual(expect.any(Function));
    expect(entriesRoute.POST).toEqual(expect.any(Function));
    expect(entryRoute.PUT).toEqual(expect.any(Function));
    expect(entryRoute.DELETE).toEqual(expect.any(Function));
    expect(conversionRoute.POST).toEqual(expect.any(Function));
    expect(entryOrderRoute.PUT).toEqual(expect.any(Function));
    expect(portraitVariantsRoute.POST).toEqual(expect.any(Function));
    expect(portraitVariantRoute.DELETE).toEqual(expect.any(Function));
    expect(rejectedRevisionRoute.POST).toEqual(expect.any(Function));
  });

  it('exposes the narrow editor read models without a whole-Draft route', () => {
    expect(dashboardRoute.GET).toEqual(expect.any(Function));
    expect(editorRoute.GET).toEqual(expect.any(Function));
    expect(diffRoute.GET).toEqual(expect.any(Function));
    expect(basicRoute.GET).toEqual(expect.any(Function));
    expect(relationsRoute.GET).toEqual(expect.any(Function));
    expect(resolutionPreviewRoute.GET).toEqual(expect.any(Function));
    expect(entriesRoute.GET).toEqual(expect.any(Function));
    expect(entryRoute.GET).toEqual(expect.any(Function));
    expect(readmeRoute.GET).toEqual(expect.any(Function));
    expect(stylesRoute.GET).toEqual(expect.any(Function));
    expect(styleRoute.GET).toEqual(expect.any(Function));
    expect(assetsRoute.GET).toEqual(expect.any(Function));
    expect(validationFindingsRoute.GET).toEqual(expect.any(Function));
    expect(packageRoute).not.toHaveProperty('GET');
  });
});
