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
    collection: { name: 'collectionimages' },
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
  const service = new FaceSearchService(config as any, { updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }) } as any, imageModel as any, faceIdentityModel as any, facePersonModel as any, {} as any, imagor as any);
  const internals = service as any;
  const qdrant = { retrieve: jest.fn().mockResolvedValue([]), search: jest.fn(), scroll: jest.fn(), searchBatch: jest.fn(), upsert: jest.fn().mockResolvedValue({}) };
  internals.ready = true;
  internals.qdrant = qdrant;
  jest.spyOn(internals, 'assertCollectionFeature').mockResolvedValue({ _id: galleryId, userId: 'owner-a' });
  jest.spyOn(internals, 'ensureReady').mockResolvedValue(true);
  return { service, internals, qdrant, imageModel, facePersonModel, faceIdentityModel, imagor };
}

function savedPreview<T extends { representativeImageId: string }>(row: T) {
  return { ...row, representativeBox: box, representativeReferenceVersion: '',
    representativeFaceQuality: clearQuality, previewImage: {
      _id: row.representativeImageId, url: 'https://example.test/' + row.representativeImageId,
      width: 2400, height: 1600,
    },
  };
}

function groupFixture(setupResult: ReturnType<typeof setup>, people: any[], identities: any[], collectionId = galleryId, userId = 'owner-a') {
  const { internals, qdrant, facePersonModel, faceIdentityModel } = setupResult;
  const stored = new Map<string, any>();
  for (const [kind, scope, records, field] of [
    ['person', collectionId, people, 'personKey'],
    ['identity', userId, identities, 'identityKey'],
  ] as const) {
    for (const row of records) {
      const point = internals.groupVectorPoint(kind, scope, row[field], row.centroid);
      stored.set(point.id, point);
    }
  }
  const metadata = (records: any[], field: string) => jest.fn((filter: any) => {
    const ids = filter[field]?.$in;
    const rows = records.filter(row => !ids || ids.includes(row[field])).map(({ centroid, ...row }) => row);
    const cursor = mockCursor(rows);
    return { select: jest.fn().mockReturnThis(), lean: jest.fn().mockImplementation(() => Object.assign(Promise.resolve(rows), { cursor: jest.fn().mockReturnValue(cursor) })) };
  });
  facePersonModel.find = metadata(people, 'personKey');
  Object.assign(faceIdentityModel, { find: metadata(identities, 'identityKey') });
  qdrant.retrieve.mockImplementation(async (_collection, request) => request.ids.map((id: string) => stored.get(id)).filter(Boolean));
  qdrant.searchBatch.mockImplementation(async (_collection, request) => request.searches.map((search: any) => {
    const kind = search.filter.must.find((filter: any) => filter.key === 'kind').match.value;
    const scope = search.filter.must.find((filter: any) => filter.key === 'scope').match.value;
    return [...stored.values()].filter(point => point.payload.kind === kind && point.payload.scope === scope)
      .map(point => ({ ...point, score: internals.cosine(search.vector, point.vector) }))
      .sort((a, b) => b.score - a.score).slice(0, search.limit);
  }));
  qdrant.upsert.mockImplementation(async (_collection, request) => {
    for (const point of request.points) stored.set(point.id, point);
    return {};
  });
  return stored;
}

describe('Face-search accuracy safeguards', () => {
  it('does not block ordinary API startup while Qdrant is starting', async () => {
    const { service, internals } = setup();
    let resolve!: () => void;
    const pending = new Promise<void>(done => { resolve = done; });
    jest.spyOn(internals, 'initQdrant').mockReturnValue(pending);
    jest.spyOn(internals, 'checkImageModel').mockResolvedValue(undefined);
    expect(service.onModuleInit()).toBeUndefined();
    const readiness = internals.readinessRefresh;
    expect(readiness).toBeDefined();
    expect(internals.ready).toBe(false);
    expect(internals.checkImageModel).not.toHaveBeenCalled();
    resolve();
    await expect(readiness).resolves.toBe(false);
    expect(internals.checkImageModel).toHaveBeenCalledTimes(1);
  });

  it('fails closed for an invalid precision without crashing application startup', async () => {
    const { service, internals } = setup({ FACE_MODEL_EXPECTED_NAME: 'buffalo_s', FACE_MODEL_EXPECTED_PRECISION: 'int8' });
    const init = jest.spyOn(internals, 'initQdrant').mockResolvedValue(undefined);
    expect(service.onModuleInit()).toBeUndefined();
    await expect(internals.readinessRefresh).resolves.toBe(false);
    expect(internals.ready).toBe(false);
    expect(internals.qdrant).toBeUndefined();
    expect(init).not.toHaveBeenCalled();
    expect(internals.nextReadinessRefreshAt).toBeGreaterThan(Date.now());
  });

  it('recovers readiness after an optional infrastructure initialization error', async () => {
    const { internals, qdrant } = setup();
    const init = jest.spyOn(internals, 'initQdrant').mockRejectedValueOnce(new Error('Qdrant unavailable'))
      .mockImplementationOnce(async () => { internals.qdrant = qdrant; });
    jest.spyOn(internals, 'checkImageModel').mockImplementation(async () => { internals.ready = true; });
    await expect(internals.refreshReadiness()).resolves.toBe(false);
    expect(internals.qdrant).toBeUndefined();
    await expect(internals.refreshReadiness()).resolves.toBe(true);
    expect(init).toHaveBeenCalledTimes(2);
  });

  function migrationFixture(personCount = 1, identityCount = 0) {
    const fixture = setup();
    const { internals, facePersonModel, faceIdentityModel, qdrant } = fixture;
    const makeRows = (count: number, kind: 'person' | 'identity') => Array.from({ length: count }, (_, index) => ({
      _id: index + 1, ...(kind === 'person' ? { collectionId: galleryId, personKey: 'p' + index } : { userId: 'owner-a', identityKey: 'i' + index }),
      centroid: basis(),
    }));
    const persons = makeRows(personCount, 'person');
    const identities = makeRows(identityCount, 'identity');
    const makeCollection = (records: any[]) => {
      const matching = (filter: any) => records.filter(row => {
        if (filter.centroid?.$exists && !Object.prototype.hasOwnProperty.call(row, 'centroid')) return false;
        if (filter._id?.$gt !== undefined && row._id <= filter._id.$gt) return false;
        if (filter._id?.$in && !filter._id.$in.includes(row._id)) return false;
        return true;
      });
      return {
        countDocuments: jest.fn(async (filter: any) => matching(filter).length),
        find: jest.fn((filter: any) => {
          const result = matching(filter).sort((a, b) => a._id - b._id);
          const cursor = {
            sort: jest.fn().mockReturnThis(),
            limit: jest.fn((count: number) => { result.splice(count); return cursor; }),
            toArray: jest.fn(async () => result.map(row => ({ ...row }))),
          };
          return cursor;
        }),
        findOne: jest.fn(async (filter: any) => matching(filter)[0] ?? null),
        bulkWrite: jest.fn(async (writes: any[], _options: any) => {
          let modifiedCount = 0;
          for (const { updateOne } of writes) {
            const row = records.find(row => row._id === updateOne.filter._id &&
              JSON.stringify(row.centroid) === JSON.stringify(updateOne.filter.centroid));
            if (row && Object.prototype.hasOwnProperty.call(row, 'centroid')) {
              delete row.centroid;
              modifiedCount++;
            }
          }
          return { modifiedCount };
        }),
      };
    };
    const personStore = makeCollection(persons);
    const identityStore = makeCollection(identities);
    (facePersonModel as any).collection = personStore;
    (faceIdentityModel as any).collection = identityStore;
    const stored = new Map<string, any>();
    qdrant.upsert.mockImplementation(async (namespace, request) => {
      for (const point of request.points) stored.set(namespace + ':' + point.id, point);
      return {};
    });
    qdrant.retrieve.mockImplementation(async (namespace, request) => request.ids.map((id: string) => stored.get(namespace + ':' + id)).filter(Boolean));
    return { ...fixture, persons, identities, personStore, identityStore, stored };
  }

  it('migrates old centroids only after read-back verification, then unsets Mongo vector fields', async () => {
    const { internals, persons, personStore, qdrant } = migrationFixture();
    qdrant.retrieve.mockResolvedValueOnce([]);
    await expect(internals.migrateLegacyCentroidBatch()).rejects.toThrow('verification failed');
    expect(personStore.bulkWrite).not.toHaveBeenCalled();
    expect(persons[0].centroid).toEqual(basis());
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    expect(personStore.bulkWrite).toHaveBeenCalledWith([{ updateOne: {
      filter: { _id: 1, centroid: basis() }, update: { $unset: { centroid: '' } },
    } }], { ordered: true, writeConcern: { w: 'majority' } });
    expect(qdrant.retrieve.mock.invocationCallOrder.at(-1)!).toBeLessThan(personStore.bulkWrite.mock.invocationCallOrder[0]);
    expect(persons[0]).not.toHaveProperty('centroid');
  });

  it('advances an indexed checkpoint through multiple batches and verifies every store before completion', async () => {
    const { internals, persons, identities, personStore, identityStore, qdrant, stored } = migrationFixture(300, 2);
    // Empty legacy schema defaults are cleared, not uploaded as zero vectors.
    persons[299].centroid = [];
    for (let batch = 0; batch < 4; batch++) {
      expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    }
    expect(await internals.migrateLegacyCentroidBatch()).toBe(true);
    expect(personStore.find.mock.calls.map(call => call[0]._id)).toEqual([undefined, { $gt: 128 }, { $gt: 256 }, { $gt: 300 }]);
    expect(personStore.countDocuments).toHaveBeenCalledTimes(1);
    expect(identityStore.countDocuments).toHaveBeenCalledTimes(1);
    expect(personStore.findOne).toHaveBeenCalledTimes(1);
    expect(identityStore.findOne).toHaveBeenCalledTimes(1);
    expect([...persons, ...identities].every(row => !Object.prototype.hasOwnProperty.call(row, 'centroid'))).toBe(true);
    expect(stored.size).toBe(301);
    expect(qdrant.upsert.mock.calls.every(call => call[1].points.length <= 128)).toBe(true);
  });

  it('does not falsely report success or advance the checkpoint when MongoDB unsets nothing', async () => {
    const { internals, persons, personStore } = migrationFixture(3);
    const log = jest.spyOn(internals.logger, 'log').mockImplementation(() => undefined);
    personStore.bulkWrite.mockResolvedValue({ modifiedCount: 0 });
    await expect(internals.migrateLegacyCentroidBatch()).rejects.toThrow('cleanup left 3 records');
    expect(persons.every(row => Object.prototype.hasOwnProperty.call(row, 'centroid'))).toBe(true);
    expect(internals.legacyCentroidMigrationStates.get('buffalo_s/person').after).toBeUndefined();
    expect(log.mock.calls.some(call => String(call[0]).includes('confirmedCleared='))).toBe(false);
  });

  it('retries a partial cleanup without re-uploading successfully cleared records', async () => {
    const { internals, persons, personStore, qdrant } = migrationFixture(3);
    const realWrite = personStore.bulkWrite.getMockImplementation()!;
    personStore.bulkWrite.mockImplementationOnce((writes, options) => realWrite(writes.slice(0, 1), options));
    await expect(internals.migrateLegacyCentroidBatch()).rejects.toThrow('cleanup left 2 records');
    expect(internals.legacyCentroidMigrationStates.get('buffalo_s/person').cleared).toBe(1);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    expect(qdrant.upsert.mock.calls.map(call => call[1].points.length)).toEqual([3, 2]);
    expect(persons.every(row => !Object.prototype.hasOwnProperty.call(row, 'centroid'))).toBe(true);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(true);
  });

  it('detects legacy fields reintroduced behind the checkpoint instead of declaring completion', async () => {
    const { internals, persons } = migrationFixture(129);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    persons[0].centroid = basis(0, 1);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    await expect(internals.migrateLegacyCentroidBatch()).rejects.toThrow('reappeared behind a checkpoint');
    expect(persons[0]).toHaveProperty('centroid');
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(true);
  });

  it('does not repeatedly copy legacy fields that a second worker keeps restoring', async () => {
    const { internals, persons, qdrant } = migrationFixture(1);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    persons[0].centroid = basis(0, 1);
    await expect(internals.migrateLegacyCentroidBatch()).rejects.toThrow('reappeared behind a checkpoint');
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    persons[0].centroid = basis();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await internals.runLegacyCentroidMigration()).toBe(false);
    }
    expect(internals.legacyCentroidMigrationPaused).toBe(true);
    expect(qdrant.upsert).toHaveBeenCalledTimes(2);
    expect(persons[0].centroid).toEqual(basis());
  });

  it('resumes from durable unsets after losing the in-memory checkpoint', async () => {
    const { internals, persons, qdrant, stored } = migrationFixture(150);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    internals.legacyCentroidMigrationStates.clear(); // simulate process restart
    expect(await internals.migrateLegacyCentroidBatch()).toBe(false);
    expect(await internals.migrateLegacyCentroidBatch()).toBe(true);
    expect(qdrant.upsert.mock.calls.map(call => call[1].points.length)).toEqual([128, 22]);
    expect(stored.size).toBe(150);
    expect(persons.every(row => !Object.prototype.hasOwnProperty.call(row, 'centroid'))).toBe(true);
  });

  it('backs off and pauses after five consecutive failed migration attempts', async () => {
    const { internals, service } = migrationFixture();
    const migrate = jest.spyOn(internals, 'migrateLegacyCentroidBatch').mockRejectedValue(new Error('MongoDB made no progress'));
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await internals.runLegacyCentroidMigration()).toBe(false);
      expect(internals.legacyCentroidMigrationFailures).toBe(attempt);
      if (attempt < 5) expect(internals.nextBackgroundSweepAt).toBeGreaterThan(Date.now());
    }
    expect(internals.legacyCentroidMigrationPaused).toBe(true);
    expect(await internals.runLegacyCentroidMigration()).toBe(false);
    expect(migrate).toHaveBeenCalledTimes(5);
    // No optional indexing entry point may bypass the migration barrier.
    const scan = jest.spyOn(internals, 'runQueuedFaceIndex');
    expect(await service.indexImage({} as any)).toBe(0);
    expect(scan).not.toHaveBeenCalled();
  });

  it('resumes after a failed batch when storage recovers', async () => {
    const { internals, persons, personStore } = migrationFixture(2);
    personStore.bulkWrite.mockRejectedValueOnce(new Error('temporary MongoDB outage'));
    expect(await internals.runLegacyCentroidMigration()).toBe(false);
    expect(internals.legacyCentroidMigrationFailures).toBe(1);
    expect(await internals.runLegacyCentroidMigration()).toBe(true);
    expect(internals.legacyCentroidMigrationFailures).toBe(0);
    expect(internals.legacyCentroidMigrationPaused).toBe(false);
    expect(persons.every(row => !Object.prototype.hasOwnProperty.call(row, 'centroid'))).toBe(true);
  });

  it('uses a consistent selected-group reference only for its scoped, vector-verified members', async () => {
    const { service, internals, qdrant } = setup({ FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62' });
    const chosen = { id: 'selected', vector: basis(), payload: { collectionId: galleryId, imageId: 'selected-photo', box, personId: 'group-a' } };
    qdrant.retrieve.mockResolvedValueOnce([chosen]).mockResolvedValueOnce([
      internals.groupVectorPoint('person', galleryId, 'group-a', unitWithScore(.8)),
    ]);
    const member = { id: 'member', score: .8, vector: unitWithScore(.58), payload: { collectionId: galleryId, imageId: 'additional-photo', personId: 'group-a', box } };
    qdrant.search.mockResolvedValueOnce([]).mockResolvedValueOnce([
      member, { ...member, payload: { ...member.payload, imageId: 'other-group', personId: 'group-b' } },
      { ...member, vector: basis(-1), payload: { ...member.payload, imageId: 'low-score' } },
      { ...member, vector: unitWithScore(.45), payload: { ...member.payload, imageId: 'conflicting-reference' } },
    ]);
    const result = await service.searchCollectionByFaceId(galleryId, 'selected');
    expect(result.images.map(image => image._id)).toEqual(['selected-photo', 'additional-photo']);
    expect(qdrant.search.mock.calls[1][1].filter.must).toContainEqual({ key: 'personId', match: { value: 'group-a' } });
  });

  it('recovers independently corroborated group members without admitting conflicting or foreign points', async () => {
    const { service, internals, qdrant } = setup({ FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62' });
    const selected = { id: 'selected', vector: basis(), payload: { collectionId: galleryId, imageId: 'selected-photo', box, personId: 'group-a' } };
    const point = (id: string, score: number, personId = 'group-a', collectionId = galleryId) => ({
      ...hit(id, score, collectionId), payload: { ...hit(id, score, collectionId).payload, personId },
    });
    qdrant.retrieve.mockImplementation(async (namespace: string) => namespace.endsWith('__groups_v1')
      ? [internals.groupVectorPoint('person', galleryId, 'group-a', unitWithScore(.8))]
      : [selected]);
    const anchors = [point('anchor-a', .8), point('anchor-b', .75)];
    qdrant.search.mockImplementation(async (_namespace: string, request: any) =>
      request.filter.must.some((item: any) => item.key === 'personId') ? [] : anchors);
    qdrant.scroll.mockResolvedValue({ points: [
      point('recovered', .53), point('conflicting', .4),
      point('foreign-group', .53, 'group-b'), point('foreign-gallery', .53, 'group-a', 'other-gallery'),
      { ...point('bad-vector', .53), vector: basis(-1) },
      point('anchor-a', .8),
    ] });
    const result = await service.searchCollectionByFaceId(galleryId, selected.id);
    expect(result.images.map(image => image._id).sort()).toEqual(['anchor-a', 'anchor-b', 'recovered', 'selected-photo']);
    expect(result.images.every(image => image.faceScore >= .62)).toBe(true);
    expect(qdrant.scroll.mock.calls[0][1].filter.must).toEqual([
      { key: 'collectionId', match: { value: galleryId } }, { key: 'personId', match: { value: 'group-a' } },
    ]);
    qdrant.searchBatch.mockImplementation(async (_namespace: string, request: any) =>
      Promise.all(request.searches.map((search: any) => qdrant.search(_namespace, search))));
    const card = { id: selected.id, personId: 'group-a', imageId: 'selected-photo',
      photoCount: 6, reference: internals.faceReference(selected) };
    await internals.verifySidebarCounts(galleryId, [card], [selected]);
    expect(card).toMatchObject({ verifiedPhotoCount: result.images.length });
  });

  it('materializes counts in a durable batch, then reads saved previews and counts without Qdrant', async () => {
    const { service, internals, qdrant, imageModel, facePersonModel } = setup({
      FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62',
    });
    const point = (imageId: string, score: number, group: string) => ({
      id: imageId + '-face',
      vector: unitWithScore(score).map(value => group === 'b' ? -value : value),
      payload: { collectionId: galleryId, imageId, personId: group, box, quality: clearQuality },
    });
    const chosen = [point('chosen-a', 1, 'a'), point('chosen-b', 1, 'b')];
    const faces = [...chosen, ...['a', 'b'].flatMap(group => [
      point('anchor1-' + group, .8, group), point('anchor2-' + group, .75, group),
      point('recover-' + group, .53, group), point('conflict-' + group, .4, group),
      point('deleted-' + group, .8, group),
      { ...point('anchor1-' + group, .8, group), id: 'duplicate-' + group },
    ])];
    const centroids = ['a', 'b'].map(group => internals.groupVectorPoint('person', galleryId, group,
      unitWithScore(.8).map(value => group === 'b' ? -value : value)));
    const lookup = new Map([...faces, ...centroids].map(p => [p.id, p]));
    qdrant.retrieve.mockImplementation(async (_namespace: string, request: any) =>
      request.ids.map((id: string) => lookup.get(id)).filter(Boolean));
    const scoped = (filter: any) => faces.filter(p => filter.must.every((f: any) => {
      const value = (p.payload as any)[f.key];
      return f.match.any ? f.match.any.includes(value) : value === f.match.value;
    }));
    const search = (request: any) => scoped(request.filter).map(p => ({
      ...p, score: internals.cosine(request.vector, p.vector),
    })).filter(p => p.score >= request.score_threshold)
      .sort((a, b) => b.score - a.score).slice(request.offset ?? 0, (request.offset ?? 0) + request.limit);
    qdrant.search.mockImplementation(async (_namespace: string, request: any) => search(request));
    qdrant.searchBatch.mockImplementation(async (_namespace: string, request: any) => request.searches.map(search));
    qdrant.scroll.mockImplementation(async (_namespace: string, request: any) => ({ points: scoped(request.filter) }));
    imageModel.find.mockImplementation((filter: any) => ({
      select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(
        filter._id.$in.filter((id: string) => !id.startsWith('deleted-')).map((id: string) => ({
          _id: id, collectionId: galleryId, url: 'https://example.test/' + id, width: 2400, height: 1600,
        })),
      ) }),
    }));
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({
      totalImages: 20, indexedImages: 20, missingImages: 0, retryingImages: 0, failedImages: 0,
    });
    const rows: any[] = chosen.map((p, i) => ({
      _id: String(i + 1).padStart(24, '0'), personKey: p.payload.personId,
      representativeFaceId: p.id, representativeImageId: p.payload.imageId, photoCount: 7,
    }));
    const collection: any = { _id: galleryId, faceSidebarPendingAt: new Date() };
    (facePersonModel as any).findOne = jest.fn((filter: any) => ({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(rows.find(row =>
        row.representativeFaceId === filter.representativeFaceId &&
        row.verifiedCountRevision === filter.verifiedCountRevision &&
        row.verifiedCountReference === filter.verifiedCountReference)),
    }));
    internals.assertCollectionFeature.mockResolvedValue(collection);
    internals.collectionModel.findOne = jest.fn(() => ({
      select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(collection),
    }));
    internals.collectionModel.updateOne.mockImplementation(async (_filter: any, update: any) => {
      Object.assign(collection, update.$set);
      for (const key of Object.keys(update.$unset || {})) delete collection[key];
      return { matchedCount: 1 };
    });
    facePersonModel.aggregate.mockImplementation((pipeline: any[]) => ({
      option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue(
        pipeline.some(stage => stage.$lookup) ? rows.map(savedPreview) : rows),
    }));
    facePersonModel.bulkWrite.mockImplementation(async (writes: any[]) => {
      for (const write of writes) {
        const row = rows.find(row => row._id === write.updateOne.filter._id);
        Object.assign(row, write.updateOne.update.$set);
        for (const key of Object.keys(write.updateOne.update.$unset || {})) delete row[key];
      }
      return { matchedCount: writes.length };
    });
    const before = await service.listCollectionFaces(galleryId);
    expect(before.sidebarCountsPending).toBe(true);
    expect(qdrant.retrieve).not.toHaveBeenCalled();
    expect(qdrant.searchBatch).not.toHaveBeenCalled();
    await internals.materializeSidebarBatch(collection);
    const workerPipeline = facePersonModel.aggregate.mock.calls.find(call => call[0].some((stage: any) => stage.$limit === 16 && !stage.$lookup) && !call[0].some((stage: any) => stage.$lookup))![0];
    expect(workerPipeline).toContainEqual({ $match: { photoCount: { $gte: 2 } } });
    expect(rows.map(row => row.verifiedPhotoCount)).toEqual([4, 4]);
    expect(rows.map(row => row.verifiedMatches.length)).toEqual([4, 4]);
    expect(rows[0].verifiedMatches.every((item: any) => !item.vector)).toBe(true);
    expect(collection.faceSidebarPendingAt).toBeUndefined();
    expect(qdrant.retrieve).toHaveBeenCalledTimes(2);
    expect(qdrant.search).not.toHaveBeenCalled();
    expect(qdrant.searchBatch).toHaveBeenCalledTimes(1);
    expect(qdrant.searchBatch.mock.calls[0][1].searches).toHaveLength(4);
    expect(qdrant.scroll).toHaveBeenCalledTimes(1);
    expect(imageModel.find).toHaveBeenCalledTimes(2);
    qdrant.retrieve.mockClear(); qdrant.searchBatch.mockClear(); qdrant.scroll.mockClear();
    imageModel.find.mockClear();
    internals.faceSidebarCache.clear(); // simulate a fresh API process
    const page = await service.listCollectionFaces(galleryId);
    expect(page.faces).toHaveLength(2);
    expect(page.faces.map((face: any) => face.verifiedPhotoCount)).toEqual([4, 4]);
    expect(page.faces.every((face: any) => face.imageUrl && !face.vector)).toBe(true);
    expect(qdrant.retrieve).not.toHaveBeenCalled();
    expect(qdrant.searchBatch).not.toHaveBeenCalled();
    expect(qdrant.scroll).not.toHaveBeenCalled();
    expect(imageModel.find).not.toHaveBeenCalled();
    expect(page.sidebarCountsPending).toBe(false);
    for (const face of page.faces) {
      const result = await service.searchCollectionByFaceId(galleryId, face.id, face.reference);
      expect(result.count).toBe(face.verifiedPhotoCount);
      expect(result.cacheHit).toBe(true);
    }
    expect(qdrant.retrieve).not.toHaveBeenCalled();
    expect(qdrant.search).not.toHaveBeenCalled();
    expect(qdrant.searchBatch).not.toHaveBeenCalled();
    // Compare the same saved membership to a fresh vector verification.
    const fresh = await service.searchCollectionByFaceId(galleryId, page.faces[0].id);
    expect(fresh.cacheHit).toBe(false);
    expect(fresh.count).toBe(page.faces[0].verifiedPhotoCount);
    // A changed image count invalidates old counts, even after restart.
    internals.collectionFaceIndexProgress.mockResolvedValue({ totalImages: 19, indexedImages: 19, missingImages: 0 });
    const changed = await service.listCollectionFaces(galleryId);
    expect(changed.faces.every((face: any) => face.verifiedPhotoCount === undefined)).toBe(true);
    expect(changed.sidebarCountsPending).toBe(true);
  });

  it('does not publish a partial count when the configured result limit is reached', async () => {
    const { internals, qdrant } = setup({ FACE_SEARCH_SCAN_LIMIT: '2', FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62' });
    const selected = { ...hit('chosen', 1), payload: { ...hit('chosen', 1).payload, personId: 'a' } };
    const card = { id: selected.id, personId: 'a', imageId: 'chosen', photoCount: 9, reference: internals.faceReference(selected) };
    qdrant.searchBatch.mockResolvedValue([[hit('first', .9), hit('second', .8)]]);
    await internals.verifySidebarCounts(galleryId, [card], [selected]);
    expect(card).not.toHaveProperty('verifiedPhotoCount');
    expect(qdrant.scroll).not.toHaveBeenCalled();
  });

  it('does not count duplicate faces from one photo as independent corroboration', async () => {
    const { service, qdrant } = setup({ FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62' });
    const chosen = { id: 'selected', vector: basis(), payload: { collectionId: galleryId, imageId: 'selected-photo', box, personId: 'group-a' } };
    qdrant.retrieve.mockResolvedValueOnce([chosen]).mockResolvedValueOnce([]);
    const anchor = { ...hit('anchor', .8), payload: { ...hit('anchor', .8).payload, personId: 'group-a' } };
    qdrant.search.mockResolvedValue([anchor, { ...anchor, id: 'duplicate' }]);
    const result = await service.searchCollectionByFaceId(galleryId, chosen.id);
    expect(result.count).toBe(2);
    expect(qdrant.scroll).not.toHaveBeenCalled();
  });

  it('requires the centroid for extended-floor recovery and two direct anchors for every new photo', async () => {
    const { internals, qdrant } = setup({ FACE_MATCH_SIMILARITY: '0.62', FACE_MATCH_MIN_SIMILARITY: '0.62' });
    const point = (id: string, score: number) => ({ ...hit(id, score), payload: { ...hit(id, score).payload, personId: 'group-a' } });
    qdrant.scroll.mockResolvedValue({ points: [point('near', .57), point('extended', .53)] });
    const anchors = [{ imageId: 'a', vector: unitWithScore(.75), score: .75 }, { imageId: 'b', vector: unitWithScore(.8), score: .8 }];
    const matches = new Map<string, number>();
    await internals.recoverGroupMatches(galleryId, basis(), { personKey: 'group-a' }, anchors, matches, .62, 100);
    expect([...matches.keys()]).toEqual(['near']);
    const weakSecond = [{ ...anchors[0] }, { imageId: 'c', vector: basis(0, -1), score: .8 }];
    const noMatches = new Map<string, number>();
    await internals.recoverGroupMatches(galleryId, basis(), { personKey: 'group-a', vector: unitWithScore(.8) }, weakSecond, noMatches, .62, 100);
    expect(noMatches.size).toBe(0);
  });

  it('does not expand the search when the stored group reference conflicts with the chosen crop', async () => {
    const { service, internals, qdrant } = setup();
    qdrant.retrieve.mockResolvedValueOnce([{ id: 'chosen', vector: basis(), payload: { collectionId: galleryId, imageId: 'photo', box, personId: 'p' } }])
      .mockResolvedValueOnce([internals.groupVectorPoint('person', galleryId, 'p', basis(0, 1))]);
    qdrant.search.mockResolvedValue([]);
    const result = await service.searchCollectionByFaceId(galleryId, 'chosen');
    expect(result.count).toBe(1);
    expect(qdrant.search).toHaveBeenCalledTimes(1);
  });

  it('reuses a complete small-scope Qdrant snapshot without rereading Mongo metadata', async () => {
    const fixture = setup();
    const { internals, qdrant, facePersonModel } = fixture;
    const p = { personKey: 'p', identityKey: 'i', centroid: basis(), faceCount: 1, representativeBox: box };
    groupFixture(fixture, [p], []);
    await internals.rankStoredGroupCandidates('person', galleryId, [basis()], 'revision-a');
    await internals.rankStoredGroupCandidates('person', galleryId, [basis()], 'revision-a');
    expect(qdrant.searchBatch).toHaveBeenCalledTimes(1);
    expect(facePersonModel.find).toHaveBeenCalledTimes(1);
    await internals.rankStoredGroupCandidates('person', galleryId, [basis()], 'revision-b');
    expect(qdrant.searchBatch).toHaveBeenCalledTimes(2);
  });

  it('uses isolated Qdrant and Mongo group namespaces and distinct revisions for each supported model', () => {
    const legacy = setup({ IMAGE_MODEL_QDRANT_COLLECTION: 'existing-index' });
    const next = setup({ IMAGE_MODEL_QDRANT_COLLECTION: 'existing-index', FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m' });
    const newPeople = {};
    const newIdentities = {};
    next.internals.facelivtv2PersonModel = newPeople;
    next.internals.facelivtv2IdentityModel = newIdentities;
    expect(legacy.internals.vectorCollection()).toBe('existing-index');
    expect(next.internals.vectorCollection()).toBe('existing-index__facelivtv2_m_v1');
    expect(next.internals.vectorCollection('buffalo_s')).toBe('existing-index');
    expect(next.internals.facePersonModel).toBe(newPeople);
    expect(next.internals.faceIdentityModel).toBe(newIdentities);
    expect(legacy.internals.facePersonModel).toBe(legacy.facePersonModel);
    expect(next.internals.faceIndexVersion()).not.toBe(legacy.internals.faceIndexVersion());
    expect(next.internals.pointId('same-photo-0')).not.toBe(legacy.internals.pointId('same-photo-0'));
  });

  it('isolates FaceLiVTv2 FP32 and INT8 namespaces, versions, and model contracts', () => {
    const fp32 = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m' });
    const int8 = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m', FACE_MODEL_EXPECTED_PRECISION: 'int8' });
    const fp32Version = 'facelivtv2_m_fp32_b556d40d_v1';
    const int8Version = 'facelivtv2_m_int8_dynamic_b556d40d_v1';
    const people = {}, identities = {};
    int8.internals.facelivtv2Int8PersonModel = people;
    int8.internals.facelivtv2Int8IdentityModel = identities;
    expect(int8.internals.facePersonModel).toBe(people);
    expect(int8.internals.faceIdentityModel).toBe(identities);
    expect(int8.internals.vectorCollection()).toBe('album_faces_insightface__facelivtv2_m_int8_v1');
    expect(int8.internals.groupVectorCollection()).not.toBe(fp32.internals.groupVectorCollection());
    expect(int8.internals.faceIndexVersion()).toBe(1002);
    expect(fp32.internals.faceIndexVersion()).toBe(1001);
    expect(int8.internals.pointId('photo-face')).not.toBe(fp32.internals.pointId('photo-face'));
    for (const [fixture, accepted, rejected] of [[int8, int8Version, fp32Version], [fp32, fp32Version, int8Version]] as const) {
      expect(fixture.internals.matchesModelContract({ model: 'facelivtv2_m', embeddingModelVersion: accepted })).toBe(true);
      expect(fixture.internals.matchesModelContract({ model: 'facelivtv2_m', embeddingModelVersion: rejected })).toBe(false);
      expect(() => fixture.internals.detectedFacesFromPayload({ model: 'facelivtv2_m', embeddingModelVersion: rejected, faces: [] })).toThrow('model changed');
      expect(fixture.internals.detectedFacesFromPayload({ model: 'facelivtv2_m', embeddingModelVersion: accepted, faces: [] })).toEqual([]);
    }
    expect(int8.internals.matchesModelContract({ model: 'facelivtv2_m', embeddingModelVersion: int8Version, modelPrecision: 'fp32' })).toBe(false);
    expect(() => setup({ FACE_MODEL_EXPECTED_NAME: 'buffalo_s', FACE_MODEL_EXPECTED_PRECISION: 'int8' }).internals.vectorCollection()).toThrow('only supported');
  });

  it.each([
    ['int8', 'facelivtv2_m', 'facelivtv2_m_int8'],
    ['fp32', 'facelivtv2_m_int8', 'facelivtv2_m'],
  ])('queues a safe rebuild when precision changes to %s', async (precision, oldProfile, newProfile) => {
    const { service, internals, qdrant } = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m', FACE_MODEL_EXPECTED_PRECISION: precision });
    const snapshot = { _id: galleryId, faceEmbeddingModel: oldProfile, faceReindexStatus: 'completed', faceReindexRunId: 'old-run' };
    internals.collectionModel.findOne = jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(snapshot) });
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    const index = jest.spyOn(internals, 'indexImageNow');
    await expect(internals.runQueuedFaceIndex({ _id: 'new-photo', collectionId: galleryId })).resolves.toBe(0);
    expect(index).not.toHaveBeenCalled();
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: galleryId, faceReindexRunId: 'old-run' }), expect.objectContaining({ $set: expect.objectContaining({ faceReindexStatus: 'preparing' }) }));
    jest.spyOn(internals, 'assertCollectionFeature').mockResolvedValue(snapshot);
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 20, indexedImages: 10, missingImages: 10, retryingImages: 0, failedImages: 0 });
    expect(await internals.faceProgressSnapshot(snapshot)).toMatchObject({ status: 'preparing', indexedImages: 0, missingImages: 20, model: newProfile });
    await expect(service.searchCollectionByFaceId(galleryId, 'old-face')).rejects.toThrow('selected model');
    expect(qdrant.retrieve).not.toHaveBeenCalled();
  });

  it('cleans all three model vector namespaces on actual deletion without clearing other photo vectors', async () => {
    const { service, internals, qdrant } = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m', FACE_MODEL_EXPECTED_PRECISION: 'int8' });
    internals.facelivtv2PersonModel = {};
    internals.facelivtv2IdentityModel = {};
    internals.facelivtv2Int8PersonModel = {};
    internals.facelivtv2Int8IdentityModel = {};
    (qdrant as any).delete = jest.fn().mockResolvedValue({});
    (qdrant as any).collectionExists = jest.fn().mockResolvedValue({ exists: true });
    await service.deleteImageFaces(galleryId, 'photo', true);
    expect((qdrant as any).delete.mock.calls.map((call: any[]) => call[0])).toEqual(['album_faces_insightface__facelivtv2_m_int8_v1']);
    (qdrant as any).delete.mockClear();
    await service.deleteImageFaces(galleryId, 'photo');
    expect((qdrant as any).delete.mock.calls.map((call: any[]) => call[0])).toEqual(['album_faces_insightface', 'album_faces_insightface__facelivtv2_m_v1', 'album_faces_insightface__facelivtv2_m_int8_v1']);
    for (const [, request] of (qdrant as any).delete.mock.calls) {
      expect(request.filter.must).toEqual([{ key: 'collectionId', match: { value: galleryId } }, { key: 'imageId', match: { value: 'photo' } }]);
    }
  });

  it('requires the pinned recognition version for the new model and never falls back to legacy vectors', () => {
    const { internals } = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m' });
    expect(internals.matchesModelContract({ model: 'facelivtv2_m', embeddingModelVersion: 'facelivtv2_m_fp32_b556d40d_v1' })).toBe(true);
    expect(internals.matchesModelContract({ model: 'facelivtv2_m' })).toBe(false);
    expect(internals.matchesModelContract({ model: 'buffalo_s' })).toBe(false);
    expect(() => internals.detectedFacesFromPayload({ faces: [] })).toThrow('model changed');
    expect(() => internals.detectedFacesFromPayload({ model: 'facelivtv2_m', embeddingModelVersion: 'other', faces: [] })).toThrow('model changed');
    expect(internals.detectedFacesFromPayload({ model: 'facelivtv2_m', embeddingModelVersion: 'facelivtv2_m_fp32_b556d40d_v1', faces: [] })).toEqual([]);
  });

  it.each(['facelivtv2_m', 'buffalo_s'])('queues a durable rebuild on switching to %s before scanning any photo', async model => {
    const { internals, service, qdrant } = setup({ FACE_MODEL_EXPECTED_NAME: model });
    const oldModel = model === 'buffalo_s' ? 'facelivtv2_m' : 'buffalo_s';
    const snapshot = { _id: galleryId, faceEmbeddingModel: oldModel, faceReindexStatus: 'completed', faceReindexRunId: 'old-run' };
    internals.collectionModel.findOne = jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(snapshot) });
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    const index = jest.spyOn(internals, 'indexImageNow');
    await expect(internals.runQueuedFaceIndex({ _id: 'new-photo', collectionId: galleryId })).resolves.toBe(0);
    expect(index).not.toHaveBeenCalled();
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: galleryId, faceReindexRunId: 'old-run' }), expect.objectContaining({ $set: expect.objectContaining({ faceReindexStatus: 'preparing' }) }));
    jest.spyOn(internals, 'assertCollectionFeature').mockResolvedValue(snapshot);
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 20, indexedImages: 10, missingImages: 10, retryingImages: 0, failedImages: 0 });
    expect(await internals.faceProgressSnapshot(snapshot)).toMatchObject({ status: 'preparing', indexedImages: 0, missingImages: 20, model });
    expect(await service.listCollectionFaces(galleryId)).toMatchObject({ status: 'preparing', faces: [] });
    await expect(service.searchCollectionByFaceId(galleryId, 'old-face')).rejects.toThrow('selected model');
    expect(qdrant.retrieve).not.toHaveBeenCalled();
  });

  it('deletes only the active model namespace on rebuild but both namespaces on real photo deletion', async () => {
    const { internals, service, qdrant } = setup({ FACE_MODEL_EXPECTED_NAME: 'facelivtv2_m' });
    internals.facelivtv2PersonModel = {};
    internals.facelivtv2IdentityModel = {};
    (qdrant as any).delete = jest.fn().mockResolvedValue({});
    (qdrant as any).collectionExists = jest.fn().mockResolvedValue({ exists: true });
    await service.deleteImageFaces(galleryId, 'photo', true);
    expect((qdrant as any).delete.mock.calls.map((call: any[]) => call[0])).toEqual(['album_faces_insightface__facelivtv2_m_v1']);
    (qdrant as any).delete.mockClear();
    await service.deleteImageFaces(galleryId, 'photo');
    expect((qdrant as any).delete.mock.calls.map((call: any[]) => call[0])).toEqual(['album_faces_insightface', 'album_faces_insightface__facelivtv2_m_v1']);
    expect((qdrant as any).delete).toHaveBeenCalledWith('album_faces_insightface', { wait: true, filter: { must: [{ key: 'collectionId', match: { value: galleryId } }, { key: 'imageId', match: { value: 'photo' } }] } });
  });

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

  it.each([0, 0.5, 0.7, 0.85, 0.9, 0.98, 1])('honors the configured sidebar visibility threshold %s', threshold => {
    const { internals } = setup({ FACE_SIDEBAR_MIN_VISIBLE: String(threshold) });
    const quality = { ...clearQuality, visibleFraction: threshold };
    expect(internals.hasClearPreviewQuality(quality)).toBe(true);
    expect(internals.hasSidebarFaceDetail(box, { width: 1800, height: 1200 }, quality)).toBe(true);
    expect(internals.hasClearPreviewQuality({ ...quality, visibleFraction: threshold - .001 })).toBe(false);
    expect(internals.hasClearPreviewQuality({ ...quality, confidence: .1 })).toBe(false);
    expect(internals.hasClearPreviewQuality({ ...quality, visibleFraction: 1.1 })).toBe(false);
  });

  it('keeps the default sidebar visibility threshold for missing or invalid configuration', () => {
    for (const settings of [{}, { FACE_SIDEBAR_MIN_VISIBLE: '' }, { FACE_SIDEBAR_MIN_VISIBLE: 'invalid' }]) {
      const { internals } = setup(settings as Record<string, string>);
      expect(internals.hasClearPreviewQuality({ ...clearQuality, visibleFraction: .97 })).toBe(false);
      expect(internals.hasClearPreviewQuality({ ...clearQuality, visibleFraction: .98 })).toBe(true);
    }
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

  it('shows completed legacy person previews immediately using one payload-only read and persists them', async () => {
    const { service, internals, qdrant, imageModel, facePersonModel } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({
      totalImages: 274, indexedImages: 274, missingImages: 0, retryingImages: 0, failedImages: 0,
    });
    const rows: any[] = ['a', 'b'].map((key, index) => ({
      _id: String(index + 1).padStart(24, '0'), personKey: key,
      representativeFaceId: 'face-' + key, representativeImageId: 'photo-' + key, photoCount: 57 - index,
      previewImage: { _id: 'photo-' + key, url: 'https://example.test/photo-' + key, width: 2400, height: 1600 },
    }));
    const points = rows.map(row => ({
      id: row.representativeFaceId, payload: { collectionId: galleryId, personId: row.personKey,
        imageId: row.representativeImageId, box, quality: clearQuality, referenceVersion: 'existing-index' },
    }));
    // Return new objects on each query, as a real aggregate would.
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(),
      exec: jest.fn(async () => rows.map(row => ({ ...row }))) });
    qdrant.retrieve.mockResolvedValue(points);
    facePersonModel.bulkWrite.mockImplementation(async (writes: any[]) => {
      for (const write of writes) Object.assign(rows.find(row => row._id === write.updateOne.filter._id), write.updateOne.update.$set);
      return { matchedCount: writes.length };
    });
    const result = await service.listCollectionFaces(galleryId);
    expect(result).toMatchObject({ indexedImages: 274, indexing: false, sidebarCountsPending: true, count: 2 });
    expect(result.faces.map(face => face.reference)).toEqual(points.map(point => internals.faceReference(point)));
    expect(result.faces.every(face => face.verifiedPhotoCount === undefined)).toBe(true);
    expect(qdrant.retrieve).toHaveBeenCalledTimes(1);
    expect(qdrant.retrieve.mock.calls[0][1]).toMatchObject({ ids: ['face-a', 'face-b'], with_vector: false });
    expect(qdrant.search).not.toHaveBeenCalled();
    expect(qdrant.searchBatch).not.toHaveBeenCalled();
    expect(qdrant.scroll).not.toHaveBeenCalled();
    expect(imageModel.find).not.toHaveBeenCalled();
    expect(facePersonModel.bulkWrite).toHaveBeenCalledTimes(1);
    expect(rows.every(row => row.representativeReferenceVersion === 'existing-index')).toBe(true);
    internals.faceSidebarCache.clear();
    await service.listCollectionFaces(galleryId);
    expect(qdrant.retrieve).toHaveBeenCalledTimes(1);
    expect(facePersonModel.bulkWrite).toHaveBeenCalledTimes(1);
  });

  it('retains saved cards when the legacy preview store is temporarily unavailable', async () => {
    const { service, internals, qdrant, facePersonModel } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 274, indexedImages: 274, missingImages: 0 });
    const saved = savedPreview({ personKey: 'a', representativeFaceId: 'face-a', representativeImageId: 'photo-a', photoCount: 57 });
    const missing = { personKey: 'b', representativeFaceId: 'face-b', representativeImageId: 'photo-b', photoCount: 30,
      previewImage: { _id: 'photo-b', url: 'https://example.test/photo-b', width: 2400, height: 1600 } };
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([saved, missing]) });
    qdrant.retrieve.mockRejectedValue(new Error('temporary timeout'));
    const result = await service.listCollectionFaces(galleryId);
    expect(result).toMatchObject({ ready: true, count: 1, sidebarPreviewUnavailable: true, sidebarCountsPending: true });
    expect(result.faces[0].id).toBe('face-a');
    expect(facePersonModel.bulkWrite).not.toHaveBeenCalled();
  });

  it('does not hydrate a representative pointing to a different group or gallery', async () => {
    const { service, internals, qdrant, facePersonModel } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({ totalImages: 274, indexedImages: 274, missingImages: 0 });
    const row = { personKey: 'a', representativeFaceId: 'face-a', representativeImageId: 'photo-a', photoCount: 57,
      previewImage: { _id: 'photo-a', url: 'https://example.test/photo-a', width: 2400, height: 1600 } };
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue([row]) });
    qdrant.retrieve.mockResolvedValue([{ id: 'face-a', payload: { collectionId: galleryId, imageId: 'photo-a', personId: 'wrong-group', box, quality: clearQuality } }]);
    const result = await service.listCollectionFaces(galleryId);
    expect(result.faces).toEqual([]);
    expect(facePersonModel.bulkWrite).not.toHaveBeenCalled();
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
      savedPreview({ personKey: 'pair', representativeFaceId: 'pair-face', representativeImageId: 'photo-1', photoCount: 2 }),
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

  it('flags Qdrant-only legacy galleries for metadata rebuild without scanning vectors on read', async () => {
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
    expect(result.faces).toEqual([]);
    expect(result.legacyLimited).toBe(true);
    expect(qdrant.scroll).not.toHaveBeenCalled();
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
    exec.mockResolvedValue([savedPreview({ personKey: 'pair', representativeFaceId: 'first-face', representativeImageId: 'photo-1', photoCount: 2 })]);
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
    facePersonModel.aggregate.mockReturnValue({ option: jest.fn().mockReturnThis(), exec: jest.fn().mockResolvedValue(rows.map(savedPreview)) });
    qdrant.retrieve.mockResolvedValue(rows.map(row => ({ id: row.representativeFaceId, payload: { collectionId: galleryId, imageId: row.representativeImageId, personId: row.personKey, box, quality: clearQuality } })));
    const result = await service.listCollectionFaces(galleryId);
    const pipeline = facePersonModel.aggregate.mock.calls[0][0];
    expect(pipeline[3]).toEqual({ $sort: { photoCount: -1, _id: -1 } });
    expect(pipeline[4]).toEqual({ $limit: 17 });
    expect(result.faces).toHaveLength(16);
    expect(result.faces.map((face: any) => face.photoCount)).toEqual(rows.slice(0, 16).map(row => row.photoCount));
    expect(result.nextCursor).toBe(rows[15].photoCount + ':' + rows[15]._id);
    expect(qdrant.retrieve).not.toHaveBeenCalled();
    expect(pipeline[6].$lookup.from).toBe('collectionimages');
    await service.listCollectionFaces(galleryId, result.nextCursor);
    expect(facePersonModel.aggregate.mock.calls[1][0][2].$match.$or).toEqual([
      { photoCount: { $lt: rows[15].photoCount } },
      { photoCount: rows[15].photoCount, cursorId: { $lt: rows[15]._id } },
    ]);
    await expect(service.listCollectionFaces(galleryId, 'invalid')).rejects.toThrow('Invalid face list cursor');
  });

  function inferenceWindowFixture(settings: Record<string, string> = {}) {
    const fixture = setup({ FACE_BACKGROUND_GAP_MS: '0', ...settings });
    const { internals } = fixture;
    internals.legacyCentroidMigrationComplete = true;
    const revisions: Record<string, any> = {
      [galleryId]: { faceReindexStatus: 'processing', faceReindexRunId: 'run-a' },
      'gallery-b': { faceReindexStatus: 'processing', faceReindexRunId: 'run-b' },
    };
    internals.collectionModel.findOne = jest.fn((filter: any) => ({
      select: jest.fn().mockReturnThis(), maxTimeMS: jest.fn().mockReturnThis(),
      lean: jest.fn(async () => revisions[filter._id]),
    }));
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    const jobs = ['photo-a', 'photo-b'].map(id => ({
      image: { _id: id, collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/' + id + '.jpg' },
      priority: true,
    }));
    const inference = jest.spyOn(internals, 'extractFacesFromImageUrl');
    jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    jest.spyOn(internals, 'assignPersonIds').mockImplementation(async (_user, _gallery, id) =>
      [{ vector: basis(), box, personId: 'group-' + id, identityKey: 'identity-' + id }]);
    const success = jest.spyOn(internals, 'markFaceIndexSuccess').mockResolvedValue(undefined);
    return { ...fixture, jobs, revisions, inference, success };
  }

  it('keeps one-photo mode by default and bounds optional inference concurrency', () => {
    expect(setup().internals.backgroundInferenceConcurrency()).toBe(1);
    expect(setup({ FACE_BACKGROUND_INFERENCE_CONCURRENCY: '2' }).internals.backgroundInferenceConcurrency()).toBe(2);
    expect(setup({ FACE_BACKGROUND_INFERENCE_CONCURRENCY: '99' }).internals.backgroundInferenceConcurrency()).toBe(3);
  });

  it('runs two model requests concurrently but serializes all centroid and progress commits in selected order', async () => {
    jest.useFakeTimers();
    try {
      const { internals, jobs, inference, success } = inferenceWindowFixture();
      const finish = new Map<string, (faces: any[]) => void>();
      inference.mockImplementation((url: any) => new Promise(resolve => finish.set(url, resolve)));
      const run = internals.indexImageWindow(jobs);
      await jest.advanceTimersByTimeAsync(0);
      expect(inference).toHaveBeenCalledTimes(2);
      expect(internals.activeFaceScans.size).toBe(2);
      finish.get(jobs[1].image.url)!([{ vector: basis(), box }]);
      await jest.advanceTimersByTimeAsync(0);
      expect(internals.assignPersonIds).not.toHaveBeenCalled();
      let releaseFirst!: () => void;
      success.mockImplementationOnce(() => new Promise<void>(resolve => { releaseFirst = resolve; }));
      finish.get(jobs[0].image.url)!([{ vector: basis(), box }]);
      await jest.advanceTimersByTimeAsync(0);
      expect(internals.assignPersonIds).toHaveBeenCalledTimes(1);
      expect(internals.assignPersonIds.mock.calls[0][2]).toBe('photo-a');
      expect(success).toHaveBeenCalledTimes(1);
      releaseFirst();
      await expect(run).resolves.toEqual([1, 1]);
      expect(success.mock.calls.map((call: any[]) => call[0])).toEqual(['photo-a', 'photo-b']);
      expect(internals.activeFaceScans.size).toBe(0);
    } finally { jest.useRealTimers(); }
  });

  it('does not commit a prefetched result after its gallery revision has changed', async () => {
    jest.useFakeTimers();
    try {
      const { internals, jobs, revisions, inference, success } = inferenceWindowFixture();
      jobs[1].image.collectionId = 'gallery-b';
      let releaseFirst!: (faces: any[]) => void;
      inference.mockImplementationOnce(() => new Promise(resolve => { releaseFirst = resolve; }));
      inference.mockResolvedValueOnce([{ vector: basis(), box }]);
      jest.spyOn(internals, 'cancelImageModelScan').mockResolvedValue(undefined);
      const run = internals.indexImageWindow(jobs);
      await jest.advanceTimersByTimeAsync(0);
      revisions['gallery-b'] = { faceReindexStatus: 'preparing', faceReindexRunId: 'new-run' };
      await jest.advanceTimersByTimeAsync(500);
      releaseFirst([{ vector: basis(), box }]);
      await expect(run).resolves.toEqual([1, 0]);
      expect(success.mock.calls.map((call: any[]) => call[0])).toEqual(['photo-a']);
      expect(internals.activeFaceScans.size).toBe(0);
    } finally { jest.useRealTimers(); }
  });

  it('releases the commit lane after an earlier inference fails and retains the earlier photo vectors', async () => {
    const { internals, jobs, inference, success } = inferenceWindowFixture();
    inference.mockRejectedValueOnce(new Error('temporary inference failure'));
    inference.mockResolvedValueOnce([{ vector: basis(), box }]);
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    await expect(internals.indexImageWindow(jobs)).resolves.toEqual([0, 1]);
    expect(failed).toHaveBeenCalledWith('photo-a', 'temporary inference failure');
    expect(internals.deleteImageFaces).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledWith('photo-b', 1);
    expect(internals.activeFaceScans.size).toBe(0);
  });

  it('does not commit later prefetched results after an earlier persistence failure', async () => {
    const { internals, jobs, inference, success } = inferenceWindowFixture();
    inference.mockResolvedValue([{ vector: basis(), box }]);
    internals.assignPersonIds.mockRejectedValueOnce(new Error('group storage unavailable'));
    jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    await expect(internals.indexImageWindow(jobs)).resolves.toEqual([0, 0]);
    expect(internals.assignPersonIds).toHaveBeenCalledTimes(1);
    expect(success).not.toHaveBeenCalled();
    expect(internals.ready).toBe(false);
  });

  it('selects distinct pending photos in a window, including when both belong to one gallery', async () => {
    const { internals } = setup();
    const gallery = { _id: galleryId };
    const query = (value: any) => ({ sort: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
    internals.collectionModel.find = jest.fn((filter: any) => query(filter.faceReindexStatus?.$in ? [gallery] : []));
    internals.collectionModel.updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 });
    internals.imageModel.findOne = jest.fn((filter: any) => query({
      _id: filter._id?.$nin?.includes('photo-a') ? 'photo-b' : 'photo-a', collectionId: galleryId, url: 'https://example.test/photo.jpg',
    }));
    const jobs = await internals.pickBackgroundFaceJobs(2);
    expect(jobs.map((job: any) => job.image._id)).toEqual(['photo-a', 'photo-b']);
    expect(internals.imageModel.findOne.mock.calls[1][0]._id).toEqual({ $nin: ['photo-a'] });
    expect(internals.imageModel.findOne.mock.calls[0][0].faceIndexBlockedVersion).toEqual({ $ne: internals.faceIndexVersion() });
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
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith({ _id: galleryId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requested }, { $set: { faceReindexStatus: 'queued', faceEmbeddingModel: 'buffalo_s' } });
  });

  it('cancels the previous same-gallery run when a restart is accepted but does not cancel another gallery', async () => {
    const { service, internals } = setup({ FACE_REINDEX_COOLDOWN_MINUTES: '0' });
    const query = (value: any) => ({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue(value) });
    internals.collectionModel.findOne = jest.fn().mockReturnValue(query({ _id: galleryId, userId: 'owner-a', faceReindexRunId: 'old-run', faceReindexStatus: 'processing' }));
    internals.collectionModel.findOneAndUpdate = jest.fn().mockReturnValue(query({ _id: galleryId }));
    internals.imageModel.countDocuments = jest.fn().mockResolvedValue(100);
    const cancel = jest.fn();
    internals.activeFaceScans.set('scan-a', { collectionId: galleryId, runId: 'old-run', cancel });
    const cancelSecond = jest.fn();
    internals.activeFaceScans.set('scan-b', { collectionId: galleryId, runId: 'old-run', cancel: cancelSecond });
    const result = await service.requestCollectionFaceReindex('owner-a', galleryId);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancelSecond).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'preparing', indexedImages: 0, totalImages: 100 });
    expect(internals.collectionModel.findOneAndUpdate.mock.calls[0][1].$set.faceReindexRunId).not.toBe('old-run');
    internals.activeFaceScans.clear();
    internals.activeFaceScans.set('scan-c', { collectionId: 'other-gallery', runId: 'old-run', cancel });
    await service.requestCollectionFaceReindex('owner-a', galleryId);
    expect(cancel).toHaveBeenCalledTimes(1);
    internals.activeFaceScans.set('scan-d', { collectionId: galleryId, runId: 'newer-run', cancel });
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
      expect(internals.activeFaceScans.size).toBe(0);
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
    expect(internals.collectionModel.updateOne).toHaveBeenCalledWith({ _id: galleryId, faceReindexStatus: 'preparing', faceReindexRequestedAt: requested, faceReindexRunId: 'new-run' }, { $set: { faceReindexStatus: 'queued', faceEmbeddingModel: 'buffalo_s' } });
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
    const fixture = setup();
    const { internals, facePersonModel, faceIdentityModel, qdrant } = fixture;
    const person = { personKey: 'existing-person', identityKey: 'existing-identity', centroid: basis(), faceCount: 2, imageCount: 2, representativeBox: box };
    groupFixture(fixture, [person], [person]);
    jest.spyOn(internals, 'backfillLegacyFacePersons').mockResolvedValue(undefined);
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
    expect(JSON.stringify(facePersonModel.bulkWrite.mock.calls)).not.toContain('centroid');
    expect(JSON.stringify(faceIdentityModel.bulkWrite.mock.calls)).not.toContain('centroid');
    expect(qdrant.upsert).toHaveBeenCalledWith('album_faces_insightface__groups_v1', expect.objectContaining({ wait: true, points: expect.any(Array) }));
    expect(qdrant.upsert.mock.calls[0][1].points).toHaveLength(4);
    expect(qdrant.searchBatch).toHaveBeenCalledTimes(2);
    expect(qdrant.searchBatch.mock.calls[0][1].searches[0]).toMatchObject({ params: { exact: true }, limit: 3 });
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

  it('reuses complete gallery candidate snapshots only within the current revision', async () => {
    const fixture = setup();
    const { internals, facePersonModel } = fixture;
    const person = { personKey: 'p', identityKey: 'i', centroid: basis(), faceCount: 2, representativeBox: box };
    groupFixture(fixture, [person], []);
    const read = async (revision?: string) => {
      const candidates: any[] = [];
      for await (const candidate of internals.loadCollectionPeople(galleryId, revision)) candidates.push(candidate);
      return candidates;
    };
    const first = await read('run-a');
    internals.updateCachedCollectionPeople(galleryId, 'run-a', [{ ...first[0], faceCount: 3 }]);
    expect((await read('run-a'))[0].faceCount).toBe(3);
    expect(facePersonModel.find).toHaveBeenCalledTimes(1);
    expect((await read('run-b'))[0].faceCount).toBe(2);
    expect(facePersonModel.find).toHaveBeenCalledTimes(2);
    await read();
    expect(facePersonModel.find).toHaveBeenCalledTimes(3);
  });

  it('does not retain an oversized or partially streamed gallery snapshot', async () => {
    const fixture = setup();
    const { internals } = fixture;
    groupFixture(fixture, Array.from({ length: 4097 }, (_, index) => ({
      personKey: String(index), identityKey: String(index), centroid: basis(),
    })), []);
    for await (const _ of internals.loadCollectionPeople(galleryId, 'run-a')) break;
    expect(internals.collectionPeopleCache.get(galleryId)).toBeUndefined();
    let count = 0;
    for await (const _ of internals.loadCollectionPeople(galleryId, 'run-a')) count++;
    expect(count).toBe(4097);
    expect(internals.collectionPeopleCache.get(galleryId)).toBeUndefined();
  });

  it('refreshes candidate snapshots after the original TTL even during continuous writes', () => {
    jest.useFakeTimers();
    try {
      const { internals } = setup();
      const candidate = { personKey: 'p', identityKey: 'i', centroid: basis(), faceCount: 1, representativeArea: 1 };
      internals.collectionPeopleCache.set(galleryId, { revision: 'r', people: new Map([['p', candidate]]) }, 60_000, 1);
      internals.identityCache.set('owner-a', [candidate], 60_000, 1);
      jest.advanceTimersByTime(59_000);
      internals.updateCachedCollectionPeople(galleryId, 'r', [{ ...candidate, faceCount: 2 }]);
      internals.updateCachedIdentities('owner-a', [{ ...candidate, faceCount: 2 }]);
      expect(internals.collectionPeopleCache.get(galleryId).people.get('p').faceCount).toBe(2);
      expect(internals.identityCache.get('owner-a')[0].faceCount).toBe(2);
      jest.advanceTimersByTime(1_001);
      expect(internals.collectionPeopleCache.get(galleryId)).toBeUndefined();
      expect(internals.identityCache.get('owner-a')).toBeUndefined();
    } finally { jest.useRealTimers(); }
  });

  it('ranks only the bounded native Qdrant candidates for large galleries and owners', async () => {
    const fixture = setup();
    const { internals, facePersonModel, faceIdentityModel, qdrant } = fixture;
    let seed = 12345;
    const sample = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296 - .5;
    };
    const people = Array.from({ length: 4000 }, (_, index) => {
      const values = Array.from({ length: 512 }, sample);
      const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
      return { personKey: 'p' + index, identityKey: 'i' + index,
        centroid: values.map(value => value / norm), faceCount: 2, representativeBox: box };
    });
    groupFixture(fixture, people, people);
    jest.spyOn(internals, 'backfillLegacyFacePersons').mockResolvedValue(undefined);
    const scan = { signal: new AbortController().signal, scanId: 'synthetic', runId: 'test-revision', check: jest.fn().mockResolvedValue(undefined) };
    const faces = people.slice(0, 10).map(person => ({ vector: person.centroid, box, quality: clearQuality }));
    const timings: number[] = [];
    for (let index = 0; index < 3; index++) {
      const start = performance.now();
      const assigned = await internals.assignPersonIds('owner-a', galleryId, 'synthetic-' + index, '', faces, scan);
      timings.push(performance.now() - start);
      expect(assigned.map((face: any) => face.personId)).toEqual(people.slice(0, 10).map(person => person.personKey));
    }
    expect(qdrant.searchBatch).toHaveBeenCalledTimes(6);
    expect(facePersonModel.find).toHaveBeenCalledTimes(3);
    expect((faceIdentityModel as any).find).toHaveBeenCalledTimes(3);
    expect(facePersonModel.find.mock.calls[0][0].personKey.$in.length).toBeLessThanOrEqual(110);
    expect(facePersonModel.bulkWrite).toHaveBeenCalledTimes(3);
    if (process.env.FACE_GROUPING_BENCHMARK === '1') {
      process.stdout.write('SYNTHETIC_GROUPING_MS mocked native search: ' + timings.map(ms => ms.toFixed(1)).join(', ') + '\n');
    }
  });

  it('returns complete identities for oversized owners without retaining their vectors', async () => {
    const fixture = setup();
    const { internals, qdrant } = fixture;
    groupFixture(fixture, [], Array.from({ length: 4097 }, (_, index) => ({ identityKey: String(index), centroid: basis() })), galleryId, 'large-owner');
    let count = 0;
    for await (const candidate of internals.loadUserIdentities('large-owner')) {
      expect(candidate.identityKey).toBe(String(count++));
    }
    expect(count).toBe(4097);
    expect(qdrant.retrieve.mock.calls.every(call => call[1].ids.length <= 128)).toBe(true);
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

  it('recovers oversized originals by trying a distinct resized preview without relaying the rejected bytes', async () => {
    const { internals } = setup();
    const oversized = new Error('Invalid image file: Image size (203707699 pixels) exceeds limit of 178956970 pixels, could be decompression bomb DOS attack.');
    const inference = jest.spyOn(internals, 'extractFacesFromImageUrl').mockRejectedValueOnce(oversized).mockResolvedValueOnce([]);
    const relay = jest.spyOn(internals, 'readImage');
    const success = jest.spyOn(internals, 'markFaceIndexSuccess').mockResolvedValue(undefined);
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    await internals.indexImageNow({ _id: 'photo-oversized', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/full.jpg', thumbnailUrl: 'https://example.test/preview.jpg' });
    expect(inference.mock.calls.map((call: any[]) => call[0])).toEqual(['https://example.test/full.jpg', 'https://example.test/preview.jpg']);
    expect(relay).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith('photo-oversized', 0);
  });

  it('blocks an oversized photo with no safe alternate instead of retrying or deleting its existing vectors', async () => {
    const { internals } = setup();
    const oversized = new Error('Image size (203707699 pixels) exceeds limit of 178956970 pixels');
    const inference = jest.spyOn(internals, 'extractFacesFromImageUrl').mockRejectedValue(oversized);
    const relay = jest.spyOn(internals, 'readImage');
    const failed = jest.spyOn(internals, 'markFaceIndexFailure').mockResolvedValue(undefined);
    const blocked = jest.spyOn(internals, 'markFaceIndexBlocked').mockResolvedValue(undefined);
    const remove = jest.spyOn(internals, 'deleteImageFaces').mockResolvedValue(undefined);
    await internals.indexImageNow({ _id: 'photo-oversized', collectionId: galleryId, userId: 'owner-a', url: 'https://example.test/full.jpg', thumbnailUrl: 'https://example.test/full.jpg' });
    expect(inference).toHaveBeenCalledTimes(1);
    expect(relay).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith('photo-oversized', oversized.message);
  });

  it('does not wait for retry on a size-blocked image, and reports the photo as skipped instead of indexed', async () => {
    const { internals } = setup();
    jest.spyOn(internals, 'collectionFaceIndexProgress').mockResolvedValue({
      totalImages: 3, indexedImages: 2, missingImages: 1, skippedImages: 1, failedImages: 0, retryingImages: 0,
    });
    expect(await internals.faceProgressSnapshot({ _id: galleryId, faceReindexStatus: 'completed' })).toMatchObject({ indexedImages: 2, skippedImages: 1, missingImages: 1, indexing: false });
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
