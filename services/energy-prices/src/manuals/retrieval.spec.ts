import { cosine, rankHybrid, topByCosine, toOrTsQuery } from './retrieval.js';

describe('cosine', () => {
  it('is 1 for identical and 0 for orthogonal vectors', () => {
    expect(cosine([1, 0], [1, 0])).toBe(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
  });
  it('is 0 for a zero or mismatched vector', () => {
    expect(cosine([0, 0], [1, 0])).toBe(0);
    expect(cosine([1, 0, 0], [1, 0])).toBe(0);
  });
});

describe('rankHybrid', () => {
  it('fuses vector and full-text ranks (reciprocal rank fusion)', () => {
    expect(
      rankHybrid(
        [
          { id: 'a', score: 0.9 },
          { id: 'b', score: 0.8 },
        ],
        [
          { id: 'b', rank: 1 },
          { id: 'c', rank: 2 },
        ],
        2,
      ),
    ).toEqual(['b', 'a']);
  });
  it('breaks ties by first appearance', () => {
    expect(
      rankHybrid([{ id: 'a', score: 1 }], [{ id: 'c', rank: 1 }], 2),
    ).toEqual(['a', 'c']);
  });
});

describe('topByCosine', () => {
  it('skips chunks without embeddings and returns the best k', () => {
    const hits = topByCosine(
      [1, 0],
      [
        { id: 'empty', embedding: [] },
        { id: 'far', embedding: [0, 1] },
        { id: 'near', embedding: [0.9, 0.1] },
      ],
      1,
    );
    expect(hits.map((h) => h.id)).toEqual(['near']);
  });
});

describe('toOrTsQuery', () => {
  it('ORs unique words and drops tsquery operators', () => {
    expect(toOrTsQuery("Eco & !Energie | eco (0,85) kWh'")).toBe(
      'eco | energie | 0 | 85 | kwh',
    );
    expect(toOrTsQuery('!!')).toBe('');
  });
});
