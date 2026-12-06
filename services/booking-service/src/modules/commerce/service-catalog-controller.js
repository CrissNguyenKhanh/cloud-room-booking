export function createServiceCatalogController(service) {
  return { list: async (_req, res) => res.json({ data: await service.list() }) };
}
