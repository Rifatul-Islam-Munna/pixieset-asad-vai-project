import { FaceSearchService } from './face-search.service';

const galleryId = 'gallery-a';
const basis = (first = 1, second = 0) => {
  const result = Array<number>(512).fill(0);
  result[0] = first;
  result[1] = second;
  return result;
};
const unitWithScore = (score: number) => basis(score, Math.sqrt(1 - score * score));
const box = { x: 10, y: 10, width: 15, height: 15 };
const clearQuality = { minPixels: 120, confidence: .95, sharpness: 180, visibleFraction: 1 };
const hit = (imageId: string, score: number, collectionId = galleryId) => ({
  id: imageId + '-face', score, vector: unitWithScore(score), payload: { collectionId, imageId, box },
});

function mockCursor<T>(items: Iterable<T>) {
  return { async *[Symbol.asyncIterator]() { yield* items; }, close: jest.fn().mockResolvedValue(undefined) };
}

function setup(settings: Record<string, string> = {}) {
  const config = { get: jest.fn((key: string) => settings[key]) };
  const imageModel = {
    find: jest.fn((filter: any) => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(
          (filter._id.$in as string[]).map(id => ({
            _id: id, collectionId: filter.collectionId,
            url: 'https://example.test/full/' + id + '.jpg',
            thumbnailUrl: 'https://example.test/thumb/' + id + '.jpg',
            width: 2400, height: 1600, metadata: {},
          })),
        ),
      }),
    })),
    updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
  };
  const facePersonModel = { find: jest.fn(), aggregate: jest.fn(), exists: jest.fn().mockResolvedValue(true), updateOne: jest.fn().mockResolvedValue({}), bulkWrite: jest.fn().mockResolvedValue({}) };
  const faceIdentityModel = { updateOne: jest.fn().mockResolvedValue({}), bulkWrite: jest.fn().mockResolvedValue({}) };
  const imagor = { isEnabled: jest.fn().mockReturnValue(false), hasWatermark: jest.fn().mockReturnValue(false), imageUrls: jest.fn() };
  const service = new FaceSearchService(config as any, {} as any, imageModel as any, faceIdentityModel as any, facePersonModel as any, {} as any, imagor as any);
  const internals = service as any;
  const qdrant = { retrieve: jest.fn(), search: jest.fn(), scroll: jest.fn() };
  internals.ready = true;
  internals.qdrant = qdrant;
  jest.spyOn(internals, 'assertCollectionFeature').mockResolvedValue({ _id: galleryId, userId: 'owner-a' });
  jest.spyOn(internals, 'ensureReady').mockResolvedValue(true);
  return { service, internals, qdrant, imageModel, facePersonModel, faceIdentityModel, imagor };
}

describe('Face-search accuracy safeguards', () => {
  it('uses the selected face, includes its source photo, filters low scores and other galleries, and deduplicates full-frame results', async () => {
    const { service, qdrant, imageModel, facePersonModel } = setup();
    qdrant.retrieve.mockResolvedValue([{ id: 'chosen-face', vector: basis(), payload: { collectionId: galleryId, imageId: 'chosen-photo', box } }]);
    qdrant.search.mockResolvedValue([hit('same-person', .83), hit('same-person', .77), hit('additional-match', .68), hit('borderline', .67), hit('wrong-person', .31), hit('other-gallery', .99, 'gallery-b')]);

    const result = await service.searchCollectionByFaceId(galleryId, 'chosen-face');

    expect(result.images.map(image => [image._id, image.faceScore])).toEqual([['chosen-photo', 1], ['same-person', .83], ['additional-match', .68]]);
    expect(result.images[0]).toMatchObject({ url: 'https://example.test/full/chosen-photo.jpg', width: 2400, height: 1600 });
    expect(qdrant.retrieve).toHaveBeenCalledWith(expect.any(String), { ids: ['chosen-face'], with_vector: true, with_payload: true });
    expect(qdrant.search).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      score_threshold: .68, params: { exact: true }, filter: { must: [{ key: 'collectionId', match: { value: galleryId } }] }, with_vector: true,
    }));
    expect(imageModel.find).toHaveBeenCalledWith({ collectionId: galleryId, _id: { $in: ['chosen-photo', 'same-person', 'additional-match'] } });
    expect(facePersonModel.find).not.toHaveBeenCalled();
  });

  it('rejects falsely high database scores and missing or malformed vectors', async () => {
    const { service, qdrant } = setup();
    qdrant.retrieve.mockResolvedValue([{ id: 'chosen-face', vector: basis(), payload: { collectionId: galleryId, imageId: 'chosen-photo', box } }]);
    qdrant.search.mockResolvedValue([
      hit('valid', .86),
      { ...hit('false-high-score', .99), vector: unitWithScore(.2) },
      { ...hit('wrong-dimension', .99), vector: [1, 0] },
      { ...hit('not-finite', .99), vector: basis(Number.NaN) },
      { ...hit('missing-vector', .99), vector: undefined },
      { ...hit('missing-box', .99), payload: { collectionId: galleryId, imageId: 'missing-box' } },
      { ...hit('verified-score', .95), vector: unitWithScore(.71) },
    ]);
    const result = await service.searchCollectionByFaceId(galleryId, 'chosen-face');
    expect(result.images.map(image => [image._id, image.faceScore])).toEqual([
      ['chosen-photo', 1], ['valid', .86], ['verified-score', .71],
    ]);
    expect(result.matching).toEqual({ policyVersion: 3, similarityThreshold: .68, metric: 'cosine', verifiedVectors: true, exact: true });
  });

  it('reports the configured threshold and applies it to independently computed scores', async () => {
    const { internals, qdrant } = setup({ FACE_MATCH_SIMILARITY: '0.72' });
    qdrant.search.mockResolvedValue([hit('below', .71), hit('above', .73), { ...hit('false-high', .99), vector: unitWithScore(.62) }]);
    const result = await internals.searchByVectors(galleryId, [basis()], { _id: galleryId });
    expect(result.images.map((image: any) => image._id)).toEqual(['above']);
    expect(result.matching.similarityThreshold).toBe(.72);
  });

  it('uses the conservative search floor even with the old 0.60 production setting', () => {
    const { internals } = setup({ FACE_MATCH_SIMILARITY: '0.60' });
    expect(internals.matchSimilarity()).toBe(.68);
  });

  it('accepts only the expected cosine vector collection schema', () => {
    const { internals } = setup();
    expect(internals.isCompatibleVectorSchema({ size: 512, distance: 'Cosine' })).toBe(true);
    expect(internals.isCompatibleVectorSchema({ size: 512, distance: 'Euclid' })).toBe(false);
    expect(internals.isCompatibleVectorSchema({ size: 128, distance: 'Cosine' })).toBe(false);
    expect(internals.isCompatibleVectorSchema({ face: { size: 512, distance: 'Cosine' } })).toBe(false);
    expect(internals.isCompatibleVectorSchema(null)).toBe(false);
  });

  it('rejects unknown quality, tiny previews, blurry crops and weak detections', () => {
    const { internals } = setup();
    expect(internals.hasSidebarFaceDetail({ x: 1, y: 1, width: 1, height: 1 }, { width: 1800, height: 1200 })).toBe(false);
    expect(internals.hasSidebarFaceDetail({ x: 0, y: 0, width: 5, height: 5 }, { width: 1800, height: 1200 })).toBe(false);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, clearQuality)).toBe(true);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, { ...clearQuality, sharpness: 36 })).toBe(false);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, { ...clearQuality, confidence: .56 })).toBe(false);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, { ...clearQuality, visibleFraction: .92 })).toBe(false);
    expect(internals.hasSidebarFaceDetail({ x: 0, y: 0, width: 2, height: 2 }, { width: 1800, height: 1200 }, clearQuality)).toBe(false);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, { minPixels: 12, confidence: .99, sharpness: 200, visibleFraction: 1 })).toBe(false);
  });

  it('prefers clear, usable preview quality and validates model metadata', () => {
    const { internals } = setup();
    const clear = { minPixels: 60, confidence: .92, sharpness: 150, visibleFraction: 1 };
    const lessClear = { minPixels: 100, confidence: .56, sharpness: 36, visibleFraction: .9 };
    expect(internals.representativeQuality(clear)).toBeGreaterThan(internals.representativeQuality(lessClear));
    expect(internals.detectedFacesFromPayload({ model: 'buffalo_s', faces: [{ embedding: basis(), boxPercent: box, quality: clear }] })[0].quality).toEqual(clear);
    expect(() => internals.readFaceQuality({ ...clear, minPixels: -1 })).toThrow('Invalid face quality metadata');
    expect(internals.readFaceQuality(undefined)).toBeUndefined();
  });

  it('uses authoritative point boxes for sidebar previews and rejects mismatched, deleted, or invalid representatives', async () => {
    const { internals } = setup();
    const valid = { id: 'chosen-face', payload: { collectionId: galleryId, imageId: 'chosen-photo', personId: 'person-a', box, quality: clearQuality, referenceVersion: 'new' } };
    const representatives = [
      { id: 'chosen-face', imageId: 'chosen-photo', personId: 'person-a', photoCount: 12 },
      { id: 'wrong-face', imageId: 'chosen-photo', personId: 'person-a', photoCount: 5 },
      { id: 'missing-face', imageId: 'gone-photo', personId: 'person-b', photoCount: 4 },
      { id: 'invalid-face', imageId: 'chosen-photo', personId: 'person-c', photoCount: 3 },
    ];
    const faces = await internals.verifiedSidebarFaces({ _id: galleryId }, representatives, [
      valid,
      { id: 'wrong-face', payload: { ...valid.payload, personId: 'person-b' } },
      { id: 'invalid-face', payload: { ...valid.payload, personId: 'person-c', box: { ...box, width: 0 } } },
    ]);
    expect(faces).toEqual([expect.objectContaining({
      id: 'chosen-face', imageId: 'chosen-photo', box,
      reference: internals.faceReference(valid),
      imageUrl: 'https://example.test/full/chosen-photo.jpg',
    })]);
  });

  it('invalidates another worker cached face list as soon as indexing advances', async () => {
    const { service, internals, facePersonModel } = setup();
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({});
    const progress = jest.spyOn(internals, 'collectionFaceIndexProgress')
      .mockResolvedValue({ totalImages: 274, indexedImages: 3, missingImages: 271, retryingImages: 0, failedImages: 0 });
    internals.cacheFaceSidebar(galleryId, { collectionId: galleryId, totalImages: 274, indexedImages: 0, missingImages: 274, faces: [], count: 0, ready: true, indexing: true });
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) });
    const result = await service.listCollectionFaces(galleryId);
    expect(result).toMatchObject({ totalImages: 274, indexedImages: 3, missingImages: 271 });
    expect(progress).toHaveBeenCalledWith(galleryId);
    expect(facePersonModel.aggregate).toHaveBeenCalledTimes(1);
    await service.listCollectionFaces(galleryId);
    expect(facePersonModel.aggregate).toHaveBeenCalledTimes(1);
  });

  it('reports a progress count failure rather than inventing zero scanned photos', async () => {
    const { internals, imageModel } = setup();
    (imageModel as any).aggregate = jest.fn(() => ({
      option: jest.fn().mockReturnThis(), exec: jest.fn().mockRejectedValue(new Error('database timeout')),
    }));
    await expect(internals.collectionFaceIndexProgress(galleryId)).rejects.toThrow('Face indexing progress is temporarily unavailable');
  });

  it('reports a fresh zero snapshot immediately when a new run is preparing, not the old completed count', async () => {
    const { internals } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({
      totalImages: 274, indexedImages: 274, missingImages: 0, retryingImages: 0, failedImages: 0,
    });
    const requestedAt = new Date();
    const result = await internals.faceProgressSnapshot({ _id: galleryId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requestedAt });
    expect(result).toMatchObject({ collectionId: galleryId, totalImages: 274, indexedImages: 0, missingImages: 274, status: 'preparing', requestedAt, indexing: true });
  });

  it('uses one collection-scoped aggregate for both public and owner progress, without querying faces', async () => {
    const { service, internals, imageModel, facePersonModel } = setup();
    const row = { totalImages: 274, indexedImages: 5, retryingImages: 1, failedImages: 1 };
    (imageModel as any).aggregate = jest.fn(() => ({
      option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([row]),
    }));
    const collection = { _id: galleryId, faceReindexStatus: 'processing', faceReindexRequestedAt: new Date() };
    internals.assertCollectionFeature.mockResolvedValue(collection);
    internals.collectionModel.findOne = jest.fn(() => ({
      select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(collection),
    }));
    const publicProgress = await service.getPublicFaceIndexProgress(galleryId);
    const ownerProgress = await service.getCollectionFaceReindexStatus('owner-a', galleryId);
    expect(publicProgress).toMatchObject({ indexedImages: 5, missingImages: 269, indexing: true });
    expect(ownerProgress).toMatchObject(publicProgress);
    expect(facePersonModel.find).not.toHaveBeenCalled();
    const pipeline = (imageModel as any).aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({ $match: { collectionId: galleryId, mediaType: { $ne: 'video' } } });
    expect(JSON.stringify(pipeline[1].$group.indexedImages)).not.toContain('faceCount');
  });

  it('resolves a collection ID directly instead of matching an ambiguous slug', async () => {
    const { internals } = setup();
    const id = '123456789012345678901234';
    internals.collectionModel.findOne = jest.fn(() => ({
      select: jest.fn().mockReturnThis(), maxTimeMS: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({ _id: id }),
    }));
    await internals.findCollection(id);
    expect(internals.collectionModel.findOne).toHaveBeenCalledWith({ _id: id });
  });

  it('always requires two distinct photos, including when the old env says one', async () => {
    const { service, internals, qdrant, facePersonModel } = setup({ FACE_SIDEBAR_MIN_PHOTOS: '1' });
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({});
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 3, indexedImages: 2, missingImages: 1 });
    const exec = jest.fn().mockResolvedValue([
      { personKey: 'pair', representativeFaceId: 'pair-face', representativeImageId: 'photo-1', photoCount: 2 },
    ]);
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec });
    qdrant.retrieve.mockResolvedValue([{ id: 'pair-face', payload: { collectionId: galleryId, imageId: 'photo-1', personId: 'pair', box, quality: clearQuality } }]);
    const result = await service.listCollectionFaces(galleryId);
    expect(result.faces).toEqual([expect.objectContaining({ id: 'pair-face', photoCount: 2 })]);
    expect(result.minPhotos).toBe(2);
    const pipeline = facePersonModel.aggregate.mock.calls[0][0];
    expect(pipeline[1].$project.photoCount).toEqual({ $size: { $setDifference: [{ $ifNull: ['$imageIds', []] }, [null, '']] } });
    expect(pipeline[2].$match.photoCount).toEqual({ $gte: 2 });
    internals.faceSidebarCache.clear();
    exec.mockResolvedValue([]);
    qdrant.retrieve.mockClear();
    const empty = await service.listCollectionFaces(galleryId);
    expect(empty.faces).toEqual([]);
    expect(qdrant.retrieve).not.toHaveBeenCalled();
    expect(qdrant.scroll).not.toHaveBeenCalled();
  });

  it('applies the two-distinct-photo minimum to legacy vector groups', async () => {
    const { service, internals, qdrant, facePersonModel } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 3, indexedImages: 3, missingImages: 0 });
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([]) });
    facePersonModel.exists.mockResolvedValue(false);
    const point = (id: string, personId: string, imageId: string) => ({ id, payload: { collectionId: galleryId, imageId, personId, box, quality: clearQuality } });
    qdrant.scroll.mockResolvedValue({ points: [
      point('one-a', 'one', 'photo-1'), point('one-b', 'one', 'photo-1'),
      point('pair-a', 'pair', 'photo-2'), point('pair-b', 'pair', 'photo-3'),
    ] });
    const result = await service.listCollectionFaces(galleryId);
    expect(result.faces).toEqual([expect.objectContaining({ id: 'pair-a', photoCount: 2 })]);
  });

  it('hides one-photo groups while indexing, then refreshes eligible groups', async () => {
    const { service, internals, qdrant, facePersonModel } = setup();
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({});
    const progress = jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 100, indexedImages: 1, missingImages: 99 });
    const exec = jest.fn().mockResolvedValue([]);
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec });
    const initial = await service.listCollectionFaces(galleryId);
    expect(initial).toMatchObject({ indexing: true, minPhotos: 2, indexedImages: 1, count: 0 });
    progress.mockResolvedValue({ totalImages: 100, indexedImages: 2, missingImages: 98 });
    exec.mockResolvedValue([{ personKey: 'pair', representativeFaceId: 'first-face', representativeImageId: 'photo-1', photoCount: 2 }]);
    qdrant.retrieve.mockResolvedValue([{ id: 'first-face', payload: { collectionId: galleryId, imageId: 'photo-1', personId: 'pair', box, quality: clearQuality } }]);
    const result = await service.listCollectionFaces(galleryId);
    expect(result).toMatchObject({ indexing: true, minPhotos: 2, indexedImages: 2, count: 1 });
    expect(result.faces[0].photoCount).toBe(2);
  });

  it('sorts by distinct photo count before limiting the page and uses count/id cursors', async () => {
    const { service, internals, qdrant, facePersonModel } = setup({ FACE_SIDEBAR_PAGE_SIZE: '16' });
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 100, indexedImages: 100, missingImages: 0 });
    const rows = Array.from({length: 17}, (_, i) => ({
      _id: (1000 - i).toString(16).padStart(24, '0'), personKey: 'p' + i, representativeFaceId: 'f' + i, representativeImageId: 'photo-' + i, photoCount: 30 - i,
    }));
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue(rows) });
    qdrant.retrieve.mockResolvedValue(rows.map(row => ({ id: row.representativeFaceId, payload: { collectionId: galleryId, imageId: row.representativeImageId, personId: row.personKey, box, quality: clearQuality } })));
    const result = await service.listCollectionFaces(galleryId);
    const pipeline = facePersonModel.aggregate.mock.calls[0][0];
    expect(pipeline[3]).toEqual({ $sort: { photoCount: -1, _id: -1 } });
    expect(pipeline[4]).toEqual({ $limit: 17 });
    expect(result.faces).toHaveLength(16);
    expect(result.faces.map((face: any) => face.photoCount)).toEqual(rows.slice(0, 16).map(row => row.photoCount));
    expect(result.nextCursor).toBe(rows[15].photoCount + ':' + rows[15]._id);
    expect(qdrant.retrieve.mock.calls[0][1].ids).toHaveLength(16);
    await service.listCollectionFaces(galleryId, result.nextCursor);
    expect(facePersonModel.aggregate.mock.calls[1][0][2].$match.$or).toEqual([
      { photoCount: { $lt: rows[15].photoCount } },
      { photoCount: rows[15].photoCount, cursorId: { $lt: rows[15]._id } },
    ]);
    await expect(service.listCollectionFaces(galleryId, 'invalid')).rejects.toThrow('Invalid face list cursor');
  });

  it('writes at most 128 deterministic points per request without duplicating photo URLs', async () => {
    const { internals, qdrant } = setup();
    const detections = Array.from({length: 260}, (_, i) => ({ vector: basis(), box, personId: 'p' + i, identityKey: 'i' + i }));
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockResolvedValue(detections);
    jest.spyOn(internals, 'assignPersonIds').mockResolvedValue(detections);
    jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    (qdrant as any).upsert = jest.fn().mockResolvedValue({});
    const image = { _id: 'photo', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' };
    expect(await internals.indexImageNow(image)).toBe(260);
    const calls = (qdrant as any).upsert.mock.calls;
    expect(calls.map((call: any) => call[1].points.length)).toEqual([128,128,4]);
    const points = calls.flatMap((call: any) => call[1].points);
    expect(new Set(points.map((point: any) => point.id)).size).toBe(260);
    expect(points[0].payload.url).toBeUndefined();
    expect(points.every((point: any) => point.payload.collectionId === galleryId)).toBe(true);
  });

  it('does not write new points after a failed stale-vector cleanup', async () => {
    const { internals, qdrant } = setup();
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockResolvedValue([{ vector: basis(), box }]);
    jest.spyOn(internals, 'deleteImageFaces').mockRejectedValue(new Error('Qdrant offline'));
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    const assign = jest.spyOn(internals, 'assignPersonIds');
    expect(await internals.indexImageNow({ _id: 'photo', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' })).toBe(0);
    expect(failed).toHaveBeenCalledWith('photo', 'old vector cleanup failed: Qdrant offline');
    expect(assign).not.toHaveBeenCalled();
  });

  it('rejects a previously displayed face reference after its point was replaced', async () => {
    const { service, internals, qdrant } = setup();
    const point = { id: 'chosen-face', vector: basis(), payload: { collectionId: galleryId, imageId: 'chosen-photo', box, referenceVersion: 'old' } };
    const reference = internals.faceReference(point);
    qdrant.retrieve.mockResolvedValue([{ ...point, payload: { ...point.payload, referenceVersion: 'new' } }]);
    await expect(service.searchCollectionByFaceId(galleryId, point.id, reference)).rejects.toThrow('Face reference changed');
    expect(qdrant.search).not.toHaveBeenCalled();
  });

  it('rejects a stale face reference whose box changed', async () => {
    const { service, internals, qdrant } = setup();
    const point = { id: 'chosen-face', vector: basis(), payload: { collectionId: galleryId, imageId: 'chosen-photo', box } };
    const reference = internals.faceReference(point);
    qdrant.retrieve.mockResolvedValue([{ ...point, payload: { ...point.payload, box: { ...box, x: 65 } } }]);
    await expect(service.searchCollectionByFaceId(galleryId, point.id, reference)).rejects.toThrow('Face reference changed');
    expect(qdrant.search).not.toHaveBeenCalled();
  });

  it('does not accept a reindex request when the required services are unavailable', async () => {
    const { service, internals } = setup();
    internals.collectionModel.findOne = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ _id: galleryId, userId: 'owner-a' }) }),
    });
    internals.collectionModel.findOneAndUpdate = jest.fn();
    jest.spyOn(internals, 'ensureReady').mockResolvedValue(false);
    const cleanup = jest.spyOn(internals, 'deleteCollectionFaces');
    await expect(service.requestCollectionFaceReindex('owner-a', galleryId)).rejects.toThrow('Face search is not ready');
    expect(internals.collectionModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it.each([['0', 0], ['1', 60000], ['30', 1800000], ['60', 3600000], ['1440', 86400000]])('respects minute cooldown %s', (value, ms) => {
    const { internals } = setup({ FACE_REINDEX_COOLDOWN_MINUTES: value, FACE_REINDEX_COOLDOWN_HOURS: '24' });
    expect(internals.reindexCooldownMs()).toBe(ms);
  });

  it('uses the legacy hours variable if minutes are absent, including fractional hours', () => {
    expect(setup().internals.reindexCooldownMs()).toBe(86400000);
    expect(setup({ FACE_REINDEX_COOLDOWN_HOURS: '0.5' }).internals.reindexCooldownMs()).toBe(1800000);
    expect(setup({ FACE_REINDEX_COOLDOWN_MINUTES: 'invalid' }).internals.reindexCooldownMs()).toBe(86400000);
    expect(setup().internals.faceIndexGapMs(true)).toBe(0);
    expect(setup().internals.faceIndexGapMs(false)).toBe(100);
  });

  it('gives a waiting manual gallery its own turn rather than selecting the oldest photo across galleries', async () => {
    const { internals } = setup();
    const newJob = { _id: 'new-gallery', faceReindexRequestedAt: new Date() };
    const oldJob = { _id: 'old-gallery', faceReindexRequestedAt: new Date(0) };
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    const pick = jest.fn(async (ids: string[]) => ({ collectionId: ids[0] }));
    expect(await internals.pickManualReindexImage([newJob, oldJob], pick)).toEqual({ collectionId: 'new-gallery' });
    expect(pick).toHaveBeenCalledTimes(1);
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'new-gallery', faceReindexRequestedAt: newJob.faceReindexRequestedAt }),
      { $set: { faceIndexLastServedAt: expect.any(Date) } },
    );
    expect(await internals.pickManualReindexImage([oldJob, newJob], pick)).toEqual({ collectionId: 'old-gallery' });
  });

  it('rotates retry-only or superseded manual jobs and proceeds to an eligible gallery', async () => {
    const { internals } = setup();
    internals.collectionModel.updateOne = jest.fn()
      .mockResolvedValueOnce({ matchedCount: 1 })
      .mockResolvedValueOnce({ matchedCount: 0 })
      .mockResolvedValueOnce({ matchedCount: 1 });
    const pick = jest.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ collectionId: 'superseded' })
      .mockResolvedValueOnce({ collectionId: 'eligible' });
    expect(await internals.pickManualReindexImage(
      [{ _id: 'retry' }, { _id: 'superseded' }, { _id: 'eligible' }], pick,
    )).toEqual({ collectionId: 'eligible' });
    expect(pick.mock.calls.map(call => call[0])).toEqual([['retry'], ['superseded'], ['eligible']]);
    expect(internals.collectionModel.updateOne).toHaveBeenCalledTimes(3);
  });

  it('reports a queued job as processing when durable indexed photos already exist', async () => {
    const { internals } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({
      totalImages: 274, indexedImages: 3, missingImages: 271, retryingImages: 0, failedImages: 0,
    });
    expect(await internals.faceProgressSnapshot({ _id: galleryId, faceReindexStatus: 'queued' })).toMatchObject({
      status: 'processing', indexedImages: 3, totalImages: 274, indexing: true,
    });
  });

  it('reserves a durable rebuild without deleting vectors on the request thread', async () => {
    const { service, internals } = setup({ FACE_REINDEX_COOLDOWN_MINUTES: '1' });
    const query = (value: any) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
    internals.collectionModel.findOne = jest.fn().mockReturnValue(query({ _id: galleryId, userId: 'owner-a' }));
    internals.collectionModel.findOneAndUpdate = jest.fn().mockReturnValue(query({ _id: galleryId }));
    internals.imageModel.countDocuments = jest.fn().mockResolvedValue(100);
    const cleanup = jest.spyOn(internals, 'deleteCollectionFaces').mockResolvedValue(undefined);
    const result = await service.requestCollectionFaceReindex('owner-a', galleryId);
    expect(result.images).toBe(100);
    expect(result.nextAllowedAt.getTime() - result.requestedAt.getTime()).toBe(60000);
    expect(internals.collectionModel.findOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({ _id: galleryId, userId: 'owner-a' }), expect.objectContaining({ $set: expect.objectContaining({ faceReindexStatus: 'preparing' }) }), expect.anything());
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('rebuild preparation resets derived fields and cannot overwrite a newer reservation', async () => {
    const { internals } = setup();
    const cleanup = jest.spyOn(internals, 'deleteCollectionFaces').mockResolvedValue(undefined);
    internals.imageModel.updateMany = jest.fn().mockResolvedValue({});
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({});
    const requested = new Date();
    await internals.prepareCollectionFaceReindex(galleryId, requested);
    expect(cleanup).toHaveBeenCalledWith(galleryId, true);
    expect(internals.imageModel.updateMany).toHaveBeenCalledWith({ collectionId: galleryId, mediaType: { $ne: 'video' } }, expect.objectContaining({ $unset: expect.objectContaining({ faceIndexedAt: 1, faceIndexVersion: 1 }) }));
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith({ _id: galleryId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requested }, { $set: { faceReindexStatus: 'queued' } });
  });

  it('cancels the previous same-gallery run when a restart is accepted but does not cancel another gallery', async () => {
    const { service, internals } = setup({ FACE_REINDEX_COOLDOWN_MINUTES: '0' });
    const query = (value: any) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
    internals.collectionModel.findOne = jest.fn().mockReturnValue(query({ _id: galleryId, userId: 'owner-a', faceReindexRunId: 'old-run', faceReindexStatus: 'processing' }));
    internals.collectionModel.findOneAndUpdate = jest.fn().mockReturnValue(query({ _id: galleryId }));
    internals.imageModel.countDocuments = jest.fn().mockResolvedValue(100);
    const cancel = jest.fn();
    internals.activeFaceScan = { collectionId: galleryId, runId: 'old-run', cancel };
    const result = await service.requestCollectionFaceReindex('owner-a', galleryId);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'preparing', indexedImages: 0, totalImages: 100 });
    expect(internals.collectionModel.findOneAndUpdate.mock.calls[0][1].$set.faceReindexRunId).not.toBe('old-run');
    internals.activeFaceScan = { collectionId: 'other-gallery', runId: 'old-run', cancel };
    await service.requestCollectionFaceReindex('owner-a', galleryId);
    expect(cancel).toHaveBeenCalledTimes(1);
    internals.activeFaceScan = { collectionId: galleryId, runId: 'newer-run', cancel };
    internals.cancelSupersededScan(galleryId, 'old-run');
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('detects a restart reserved on another API process and aborts the running scan', async () => {
    jest.useFakeTimers();
    try {
      const { internals } = setup();
      let revision = { faceReindexStatus: 'processing', faceReindexRunId: 'old-run' };
      internals.collectionModel.findOne = jest.fn(() => ({
        select: jest.fn().mockReturnThis(), maxTimeMS: jest.fn().mockReturnThis(),
        lean: jest.fn(async () => revision),
      }));
      const cancelRemote = jest.spyOn(internals, 'cancelImageModelScan').mockResolvedValue(undefined);
      const started = jest.fn();
      jest.spyOn(internals, 'indexImageNow').mockImplementation((_image: any, scan: any) => {
        started();
        return new Promise((_resolve, reject) => scan.signal.addEventListener('abort', () => reject(scan.signal.reason), { once: true }));
      });
      const pending = internals.runQueuedFaceIndex({ _id: 'photo', collectionId: galleryId }, true);
      await jest.advanceTimersByTimeAsync(0);
      expect(started).toHaveBeenCalledTimes(1);
      revision = { faceReindexStatus: 'preparing', faceReindexRunId: 'new-run' };
      await jest.advanceTimersByTimeAsync(500);
      await expect(pending).resolves.toBe(0);
      expect(cancelRemote).toHaveBeenCalledTimes(1);
      expect(internals.activeFaceScan).toBeUndefined();
      expect(internals.nextFaceIndexAt).toBe(0);
      expect(jest.getTimerCount()).toBe(0);
    } finally { jest.useRealTimers(); }
  });

  it('discards cancelled inference without persisting vectors, progress, or a failed attempt', async () => {
    const { internals, imageModel } = setup();
    const controller = new AbortController();
    const scan = { signal: controller.signal, scanId: 'scan', check: async () => controller.signal.throwIfAborted() };
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockImplementation(async () => {
      controller.abort(new Error('superseded'));
      return [{ vector: basis(), box }];
    });
    const cleanup = jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    const assign = jest.spyOn(internals, 'assignPersonIds');
    await expect(internals.indexImageNow({ _id: 'photo', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' }, scan)).rejects.toThrow('superseded');
    expect(cleanup).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(imageModel.updateOne).not.toHaveBeenCalled();
  });

  it('does not write vectors or progress if the run changes during grouping', async () => {
    const { internals, qdrant, imageModel } = setup();
    const controller = new AbortController();
    const scan = { signal: controller.signal, scanId: 'scan', check: async () => controller.signal.throwIfAborted() };
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockResolvedValue([{ vector: basis(), box }]);
    jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    jest.spyOn(internals, 'assignPersonIds').mockImplementation(async () => {
      controller.abort(new Error('superseded'));
      return [{ vector: basis(), box, personId: 'person', identityKey: 'identity' }];
    });
    (qdrant as any).upsert = jest.fn();
    await expect(internals.indexImageNow({ _id: 'photo', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' }, scan)).rejects.toThrow('superseded');
    expect((qdrant as any).upsert).not.toHaveBeenCalled();
    expect(imageModel.updateOne).not.toHaveBeenCalled();
  });

  it('clears only the requested collection vectors before resetting image progress, and fences cleanup by run ID', async () => {
    const { internals, qdrant, facePersonModel, faceIdentityModel } = setup();
    (qdrant as any).delete = jest.fn().mockResolvedValue({});
    internals.collectionModel.findById = jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue({ userId: 'owner-a' }) });
    facePersonModel.find.mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([{ identityKey: 'shared', faceCount: 2, imageCount: 2 }]) });
    (facePersonModel as any).deleteMany = jest.fn().mockResolvedValue({});
    internals.imageModel.updateMany = jest.fn().mockResolvedValue({});
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({});
    const requested = new Date();
    await internals.prepareCollectionFaceReindex(galleryId, requested, 'new-run');
    expect((qdrant as any).delete).toHaveBeenCalledWith(expect.any(String), { wait: true, filter: { must: [{ key: 'collectionId', match: { value: galleryId } }] } });
    expect(faceIdentityModel.bulkWrite).toHaveBeenCalledWith([{ updateOne: { filter: { userId: 'owner-a', identityKey: 'shared', collectionIds: galleryId }, update: { $pull: { collectionIds: galleryId }, $inc: { faceCount: -2, imageCount: -2 } } } }], { ordered: true });
    expect((facePersonModel as any).deleteMany).toHaveBeenCalledWith({ collectionId: galleryId });
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith({ _id: galleryId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requested, faceReindexRunId: 'new-run' }, { $set: { faceReindexStatus: 'queued' } });
    expect((qdrant as any).delete.mock.invocationCallOrder[0]).toBeLessThan(internals.imageModel.updateMany.mock.invocationCallOrder[0]);
  });

  it('does not retry a timed-out inference as a second byte-upload scan', async () => {
    const { internals } = setup();
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockRejectedValue(new Error('aborted'));
    const fetchImage = jest.spyOn(internals, 'readImage').mockResolvedValue(Buffer.from('synthetic'));
    const scan = jest.spyOn(internals, 'extractFaces').mockResolvedValue([]);
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    await internals.indexImageNow({ _id: 'photo', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' });
    expect(fetchImage).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith('photo', 'aborted');
  });

  it('rejects a face reference from another gallery', async () => {
    const { service, qdrant } = setup();
    qdrant.retrieve.mockResolvedValue([{ id: 'foreign-face', vector: basis(), payload: { collectionId: 'gallery-b', imageId: 'foreign' } }]);
    await expect(service.searchCollectionByFaceId(galleryId, 'foreign-face')).rejects.toThrow('Face not found');
    expect(qdrant.search).not.toHaveBeenCalled();
  });

  it('paginates exact result vectors in bounded batches instead of cutting matches at 512', async () => {
    const { internals, qdrant } = setup();
    const hits = Array.from({ length: 513 }, (_, i) => hit('photo-' + i, .8));
    qdrant.search.mockResolvedValueOnce(hits.slice(0, 512)).mockResolvedValueOnce(hits.slice(512));
    const result = await internals.searchByVectors(galleryId, [basis()], { _id: galleryId });
    expect(result.count).toBe(513);
    expect(result.truncated).toBe(false);
    expect(qdrant.search.mock.calls.map(call => call[1].limit)).toEqual([512, 512]);
    expect(qdrant.search.mock.calls[1][1].offset).toBe(512);
  });

  it('reports when the configured safety ceiling is reached', async () => {
    const { internals, qdrant } = setup({ FACE_SEARCH_SCAN_LIMIT: '2' });
    qdrant.search.mockResolvedValue([hit('one', .8), hit('two', .7)]);
    const result = await internals.searchByVectors(galleryId, [basis()], { _id: galleryId });
    expect(result.count).toBe(2);
    expect(result.truncated).toBe(true);
  });

  it('preserves the exact best match and runner-up margin when streaming candidates', async () => {
    const { internals } = setup();
    const candidates = Array.from({ length: 260 }, (_, index) => ({
      id: index, centroid: unitWithScore((index + 1) / 261),
    }));
    const vectors = [basis(), basis(0, 1), basis(.6, .8), basis()];
    const ranked = await internals.rankCandidates(mockCursor(candidates), vectors);
    for (let index = 0; index < vectors.length; index++) {
      const excluded = new Set(ranked[index].slice(0, index).map(candidate => candidate.id));
      const full = candidates.filter(candidate => !excluded.has(candidate.id));
      const bounded = ranked[index].filter(candidate => !excluded.has(candidate.id));
      expect(internals.unambiguousMatch(bounded, vectors[index], .58))
        .toBe(internals.unambiguousMatch(full, vectors[index], .58));
      expect(ranked[index].length).toBeLessThanOrEqual(vectors.length + 1);
    }
  });

  it('limits simultaneous exact searches without dropping results', async () => {
    const { internals, qdrant } = setup();
    let active = 0;
    let peak = 0;
    qdrant.search.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise(resolve => setImmediate(resolve));
        return [hit('same-photo', .8)];
      } finally { active--; }
    });
    const results = await Promise.all(Array.from({ length: 12 }, () =>
      internals.searchByVectors(galleryId, [basis()], { _id: galleryId })));
    expect(peak).toBe(2);
    expect(results.every(result => result.count === 1 && result.images[0]._id === 'same-photo')).toBe(true);
  });

  it('does not assign an ambiguous face to an existing person group', () => {
    const { internals } = setup();
    expect(internals.unambiguousMatch([{ centroid: unitWithScore(.8) }, { centroid: unitWithScore(.77) }], basis(), .58)).toBeUndefined();
    const clear = { centroid: unitWithScore(.9) };
    expect(internals.unambiguousMatch([clear, { centroid: unitWithScore(.6) }], basis(), .58)).toBe(clear);
    expect(internals.unambiguousMatch([{ centroid: unitWithScore(.4) }], basis(), .58)).toBeUndefined();
  });

  it('never groups two different face positions in one photo under the same person or global identity', async () => {
    const { internals, facePersonModel, faceIdentityModel } = setup();
    const person = { personKey: 'existing-person', identityKey: 'existing-identity', centroid: basis(), faceCount: 2, imageCount: 2, representativeBox: box };
    facePersonModel.find.mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockReturnThis(), cursor: jest.fn().mockReturnValue(mockCursor([person])) });
    jest.spyOn(internals, 'backfillLegacyFacePersons').mockResolvedValue(undefined);
    jest.spyOn(internals, 'loadUserIdentities').mockReturnValue(mockCursor([{ ...person, representativeArea: 225 }]));
    const assigned = await internals.assignPersonIds('owner-a', galleryId, 'group-photo', 'https://example.test/group.jpg', [
      { vector: basis(), box },
      { vector: basis(), box: { ...box, x: 50 } },
    ]);
    expect(assigned).toHaveLength(2);
    expect(assigned[0].personId).toBe('existing-person');
    expect(assigned[0].identityKey).toBe('existing-identity');
    expect(assigned[1].personId).not.toBe(assigned[0].personId);
    expect(assigned[1].identityKey).not.toBe(assigned[0].identityKey);
    expect(facePersonModel.bulkWrite).toHaveBeenCalledTimes(1);
    expect(faceIdentityModel.bulkWrite).toHaveBeenCalledTimes(1);
    expect(facePersonModel.bulkWrite.mock.calls[0][0]).toHaveLength(2);
    expect(faceIdentityModel.bulkWrite.mock.calls[0][0]).toHaveLength(2);
  });

  it('expires inactive vector and sidebar caches even without another request', () => {
    jest.useFakeTimers();
    try {
      const { service, internals } = setup();
      internals.identityCache.set('inactive-owner', [{ centroid: basis() }], 60_000, 1);
      internals.cacheFaceSidebar(galleryId, { faces: [{ id: 'face' }] });
      const identityDelete = jest.spyOn(internals.identityCache, 'delete');
      const sidebarDelete = jest.spyOn(internals.faceSidebarCache, 'delete');
      jest.advanceTimersByTime(60_001);
      service.pruneFaceCaches();
      expect(identityDelete).toHaveBeenCalledWith('inactive-owner');
      expect(sidebarDelete).toHaveBeenCalledWith(galleryId);
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns complete identities for oversized owners without retaining their vectors', async () => {
    const { internals, faceIdentityModel } = setup();
    const cursor = mockCursor(Array.from({ length: 4097 }, (_, index) => ({ identityKey: String(index), centroid: basis() })));
    const query = { select: jest.fn().mockReturnThis(), lean: jest.fn().mockReturnThis(), cursor: jest.fn().mockReturnValue(cursor) };
    Object.assign(faceIdentityModel, { find: jest.fn().mockReturnValue(query) });
    let count = 0;
    for await (const candidate of internals.loadUserIdentities('large-owner')) {
      expect(candidate.identityKey).toBe(String(count++));
    }
    expect(count).toBe(4097);
    expect(query.cursor).toHaveBeenCalledWith({ batchSize: 64 });
    expect(cursor.close).toHaveBeenCalledTimes(1);
    expect(internals.identityCache.get('large-owner')).toBeUndefined();
  });

  it('rejects a multi-face search upload rather than returning a union of different people', async () => {
    const { service, internals, qdrant } = setup();
    jest.spyOn(internals, 'extractFaces').mockResolvedValue([{ vector: basis(), box }, { vector: basis(0, 1), box: { ...box, x: 50 } }]);
    await expect(service.searchCollection(galleryId, { buffer: Buffer.from('synthetic') } as any)).rejects.toThrow('just the person');
    expect(qdrant.search).not.toHaveBeenCalled();
  });

  it('uses the higher-resolution existing full-frame derivative and preserves the watermark settings', () => {
    const { internals, imagor } = setup();
    imagor.isEnabled.mockReturnValue(true);
    imagor.imageUrls.mockReturnValue({ url: 'https://example.test/view', responsive: { small: 'https://example.test/small' } });
    const watermark = { text: 'Example', opacity: 25 };
    const source = internals.faceIndexImageUrl({ originalObjectKey: 'original.jpg', url: 'https://example.test/gallery', width: 2400, height: 1600, metadata: { imagorWatermark: watermark } });
    expect(source).toBe('https://example.test/view');
    expect(imagor.imageUrls).toHaveBeenCalledWith('original.jpg', watermark, { width: 2400, height: 1600 });
  });

  it('rejects incompatible model responses and invalid embeddings, instead of silently marking zero faces', () => {
    const { internals } = setup({ FACE_MODEL_EXPECTED_NAME: 'buffalo_s' });
    expect(() => internals.detectedFacesFromPayload({ model: 'buffalo_l', faces: [] })).toThrow('model changed');
    expect(internals.ready).toBe(false);
    expect(() => internals.detectedFacesFromPayload({})).toThrow('Invalid face model response');
    expect(() => internals.detectedFacesFromPayload({ faces: [{ embedding: [1, 2], boxPercent: box }] })).toThrow('Invalid face embedding');
    expect(internals.detectedFacesFromPayload({ model: 'buffalo_s', faces: [{ embedding: basis(2, 0), boxPercent: box }] })[0].vector).toEqual(basis());
  });

  it('retains existing face points if inference and image fallback fail', async () => {
    const { internals } = setup();
    jest.spyOn(internals, 'extractFacesFromImageUrl').mockRejectedValue(new Error('temporary inference outage'));
    jest.spyOn(internals, 'readImage').mockResolvedValue(null);
    const remove = jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    await internals.indexImageNow({ _id: 'photo-1', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/photo.jpg' });
    expect(remove).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalled();
  });
});
