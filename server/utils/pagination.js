// ============================================================
// StudySprint - Pagination Helper
// ============================================================

/**
 * Parses `page` and `limit` query parameters safely with sane bounds.
 * Defaults to page=1, limit=20 (max 100) so existing clients work seamlessly.
 */
function parsePagination(query = {}, defaultLimit = 20) {
  const rawPage = parseInt(query.page, 10);
  const rawLimit = parseInt(query.limit, 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : defaultLimit;
  const offset = (page - 1) * limit;

  return { page, limit, offset };
}

function buildPaginationMeta(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  };
}

module.exports = { parsePagination, buildPaginationMeta };
