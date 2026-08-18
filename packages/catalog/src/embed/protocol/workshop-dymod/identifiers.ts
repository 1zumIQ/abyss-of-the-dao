import { z } from 'zod';

export const workshopDymodAssetIdSchemaV1 = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);
