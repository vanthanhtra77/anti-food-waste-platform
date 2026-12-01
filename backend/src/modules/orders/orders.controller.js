const ordersService = require('./orders.service');

async function reserveOrder(req, res, next) {
  try {
    const result = await ordersService.reserveOrder(req.user.id, req.body || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listMyOrders(req, res, next) {
  try {
    const result = await ordersService.listCustomerOrders(req.user.id, req.query || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getOrderTicket(req, res, next) {
  try {
    const result = await ordersService.getOrderTicket(req.params.id, req.user);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function cancelOrder(req, res, next) {
  try {
    const result = await ordersService.cancelOrder(req.params.id, req.user, req.body || {});
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  reserveOrder,
  listMyOrders,
  getOrderTicket,
  cancelOrder,
};
