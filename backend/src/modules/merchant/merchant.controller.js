const merchantService = require('./merchant.service');

async function getDashboard(req, res, next) {
  try {
    const result = await merchantService.getDashboard(req.user.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listProducts(req, res, next) {
  try {
    const result = await merchantService.listProducts(req.user.id, req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const result = await merchantService.createProduct(req.user.id, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const result = await merchantService.updateProduct(req.user.id, req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function convertProductToFree(req, res, next) {
  try {
    const result = await merchantService.convertProductToFree(req.user.id, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function recallProduct(req, res, next) {
  try {
    const result = await merchantService.recallProduct(req.user.id, req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listSlots(req, res, next) {
  try {
    const result = await merchantService.listSlots(req.user.id, req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function createSlot(req, res, next) {
  try {
    const result = await merchantService.createSlot(req.user.id, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function deleteSlot(req, res, next) {
  try {
    const result = await merchantService.deleteSlot(req.user.id, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listReviews(req, res, next) {
  try {
    const result = await merchantService.listReviews(req.user.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateStore(req, res, next) {
  try {
    const result = await merchantService.updateStore(req.user.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  listProducts,
  createProduct,
  updateProduct,
  convertProductToFree,
  recallProduct,
  listSlots,
  createSlot,
  deleteSlot,
  listReviews,
  updateStore,
};
