const express = require('express');
const router = express.Router();
const {
  insertLiquidationCourts,
} = require('../../../controllers/gestion/liquidation-courts/insertLiquidationCourts.controller');
const {
  consultLiquidaciones,
  getLiquidacionDetail,
  updateLiquidacion,
  anularLiquidacion,
  deleteLiquidacion,
  finalizarLiquidacion,
} = require('../../../controllers/gestion/liquidation-courts/liquidationCourts.controller');

/**
 * @swagger
 * tags:
 *   name: Gestión
 *   description: Endpoints del módulo de liquidación de corte
 */

router.get('/consult', consultLiquidaciones);
router.get('/:id', getLiquidacionDetail);
router.post('/', insertLiquidationCourts);
router.post('/update', updateLiquidacion);
router.post('/anular', anularLiquidacion);
router.post('/delete', deleteLiquidacion);
router.post('/finalizar', finalizarLiquidacion);

module.exports = router;
