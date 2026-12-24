const discoveryService = require('./discovery.service');

async function getNearbyProducts(req, res, next) {
  try {
    const result = await discoveryService.getNearbyProducts(req.query || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getImpactSummary(req, res, next) {
  try {
    const result = await discoveryService.getImpactSummary();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getProductDetail(req, res, next) {
  try {
    const result = await discoveryService.getProductDetail(req.params.id);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getNearbyProducts,
  getImpactSummary,
  getProductDetail,
};
