const checkinService = require('./checkin.service');

async function listMerchantOrders(req, res, next) {
  try {
    const result = await checkinService.listMerchantOrders(req.user.id, req.query || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function verifyQr(req, res, next) {
  try {
    const result = await checkinService.verifyQr(req.user.id, req.body || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function confirmHandover(req, res, next) {
  try {
    const result = await checkinService.confirmHandover(req.user.id, req.params.id, req.body || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMerchantOrders,
  verifyQr,
  confirmHandover,
};
