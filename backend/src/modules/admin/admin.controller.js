const adminService = require('./admin.service');

async function getDashboard(req, res, next) {
  try {
    const result = await adminService.getDashboard();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listStores(req, res, next) {
  try {
    const result = await adminService.listStores(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listPendingStores(req, res, next) {
  try {
    const result = await adminService.listStores({ status: 'PENDING_APPROVAL' });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateStoreApproval(req, res, next) {
  try {
    const result = await adminService.updateStoreApproval(req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listCategories(req, res, next) {
  try {
    const result = await adminService.listCategories();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function createCategory(req, res, next) {
  try {
    const result = await adminService.createCategory(req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateCategory(req, res, next) {
  try {
    const result = await adminService.updateCategory(req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function deleteCategory(req, res, next) {
  try {
    const result = await adminService.deleteCategory(req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listPenalties(req, res, next) {
  try {
    const result = await adminService.listPenalties(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function waivePenalty(req, res, next) {
  try {
    const result = await adminService.waivePenalty(req.user.id, req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listReviews(req, res, next) {
  try {
    const result = await adminService.listReviews(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateReviewStatus(req, res, next) {
  try {
    const result = await adminService.updateReviewStatus(req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const result = await adminService.listUsers(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function updateUserStatus(req, res, next) {
  try {
    const result = await adminService.updateUserStatus(req.user.id, req.params.id, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  listStores,
  listPendingStores,
  updateStoreApproval,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listPenalties,
  waivePenalty,
  listReviews,
  updateReviewStatus,
  listUsers,
  updateUserStatus,
};
