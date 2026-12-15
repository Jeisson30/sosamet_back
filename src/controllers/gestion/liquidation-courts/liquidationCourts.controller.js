const { queryAsync, runInTransaction } = require('../../../utils/dbTransaction');

const toInt = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

const PERFILES_VE_TODAS = new Set([1, 2, 4, 10]);

const usuarioVeTodas = (req) =>
  PERFILES_VE_TODAS.has(toInt(req.user?.id_perfil));

const requireAdmin = (req, res) => {
  if (toInt(req.user?.id_perfil) !== 1) {
    res.status(403).json({
      Codigo: 0,
      Mensaje: 'Solo un administrador puede realizar esta acción.',
    });
    return false;
  }
  return true;
};

/**
 * GET /api/gestion/liquidation-courts/consult
 */
const consultLiquidaciones = async (req, res) => {
  try {
    const idUsuario = toInt(req.user?.id_usuario);
    const veTodas = usuarioVeTodas(req);

    const buscar =
      req.query.buscar != null ? String(req.query.buscar).trim() : '';
    let encargado_id = toInt(req.query.encargado_id);
    const empresa_id = toInt(req.query.empresa_id);
    const estado = toInt(req.query.estado);
    const fecha_desde =
      req.query.fecha_desde != null && String(req.query.fecha_desde).trim()
        ? String(req.query.fecha_desde).trim()
        : null;
    const fecha_hasta =
      req.query.fecha_hasta != null && String(req.query.fecha_hasta).trim()
        ? String(req.query.fecha_hasta).trim()
        : null;

    if (!veTodas) {
      encargado_id = idUsuario;
    } else if (encargado_id == null) {
      encargado_id = 0;
    }

    const results = await queryAsync(
      'CALL SP_CONSULTAR_LIQUIDACIONES_CORTE(?, ?, ?, ?, ?, ?)',
      [
        buscar || null,
        encargado_id || 0,
        empresa_id || 0,
        estado || 0,
        fecha_desde,
        fecha_hasta,
      ]
    );
    const items = Array.isArray(results?.[0]) ? results[0] : [];

    return res.status(200).json({
      Codigo: 1,
      Mensaje: 'OK',
      ve_todas: veTodas,
      items,
    });
  } catch (err) {
    console.error('consultLiquidaciones:', err);
    return res.status(500).json({
      Codigo: 0,
      Mensaje:
        err?.sqlMessage || err?.message || 'Error al consultar liquidaciones.',
      ve_todas: false,
      items: [],
    });
  }
};

/**
 * GET /api/gestion/liquidation-courts/:id
 */
const getLiquidacionDetail = async (req, res) => {
  try {
    const id = toInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        Codigo: 0,
        Mensaje: 'id_liquidacion es obligatorio.',
        cabecera: null,
        resumen: null,
        items: [],
      });
    }

    const rows = await queryAsync(
      `SELECT
         LC.id_liquidacion,
         LC.consecutivo,
         LC.nombre_corte,
         LC.tipo_corte,
         LC.empresa_asociada_id,
         E.nombre_empresa AS empresa_asociada,
         LC.encargado_id,
         CONCAT(IFNULL(U.nombre, ''), ' ', IFNULL(U.apellido, '')) AS encargado,
         LC.observaciones,
         LC.estado,
         CASE LC.estado
           WHEN 2 THEN 'Completado'
           WHEN 3 THEN 'Anulado'
           ELSE 'En proceso'
         END AS estado_label,
         LC.fecha_creacion,
         LC.fecha_finalizado
       FROM liquidacion_corte LC
       LEFT JOIN usuarios U ON U.id_usuario = LC.encargado_id
       LEFT JOIN empresa E ON E.id = LC.empresa_asociada_id
       WHERE LC.id_liquidacion = ?`,
      [id]
    );
    const cabecera = Array.isArray(rows) ? rows[0] || null : null;
    if (!cabecera) {
      return res.status(404).json({
        Codigo: 0,
        Mensaje: 'Liquidación no encontrada.',
        cabecera: null,
        resumen: null,
        items: [],
      });
    }

    if (!usuarioVeTodas(req)) {
      const uid = toInt(req.user?.id_usuario);
      if (toInt(cabecera.encargado_id) !== uid) {
        return res.status(403).json({
          Codigo: 0,
          Mensaje: 'No tiene permiso para ver esta liquidación.',
          cabecera: null,
          resumen: null,
          items: [],
        });
      }
    }

    const det = await queryAsync(
      `SELECT subtotal, seguridad_social, maquinaria_aseo, casino,
              retegarantia, prestamos, otros, total
         FROM liquidacion_corte_detalle
        WHERE id_liquidacion = ?
        LIMIT 1`,
      [id]
    );
    const resumen = Array.isArray(det) ? det[0] || null : null;

    const items = await queryAsync(
      `SELECT id_plano, ref, insumo, no_orden, no_contrato, tipo_vinculo, obra,
              item, tipo_actividad, descripcion, ubicacion, cantidad, um,
              ancho, alto, fondo, observaciones, vr_unitario, vr_total
         FROM liquidacion_corte_plano
        WHERE id_liquidacion = ?
        ORDER BY id_plano ASC`,
      [id]
    );

    return res.status(200).json({
      Codigo: 1,
      Mensaje: 'OK',
      cabecera,
      resumen,
      items: Array.isArray(items) ? items : [],
    });
  } catch (err) {
    console.error('getLiquidacionDetail:', err);
    return res.status(500).json({
      Codigo: 0,
      Mensaje: err?.sqlMessage || err?.message || 'Error al consultar detalle.',
      cabecera: null,
      resumen: null,
      items: [],
    });
  }
};

/**
 * POST /api/gestion/liquidation-courts/update
 */
const updateLiquidacion = async (req, res) => {
  try {
    if (!requireAdmin(req, res)) return;

    const body = req.body || {};
    const id_liquidacion = toInt(body.id_liquidacion);
    const nombre_corte = String(body.nombre_corte || '').trim();
    const tipo_corte = String(body.tipo_corte || '').trim();
    const empresa_asociada_id = toInt(body.empresa_asociada_id);
    const encargado_id = toInt(body.encargado_id);
    const observaciones =
      body.observaciones != null ? String(body.observaciones) : null;

    if (!id_liquidacion || !nombre_corte || !empresa_asociada_id || !encargado_id) {
      return res.status(400).json({
        Codigo: 0,
        Mensaje: 'Datos incompletos para actualizar.',
      });
    }

    const results = await queryAsync(
      'CALL SP_ACTUALIZAR_LIQUIDACION_CORTE(?, ?, ?, ?, ?, ?)',
      [
        id_liquidacion,
        nombre_corte,
        tipo_corte,
        empresa_asociada_id,
        encargado_id,
        observaciones,
      ]
    );
    const row = Array.isArray(results?.[0]) ? results[0][0] : results?.[0];

    return res.status(200).json({
      Codigo: Number(row?.Codigo) === 1 ? 1 : 0,
      Mensaje: row?.Mensaje || 'Liquidación actualizada.',
      id_liquidacion: row?.id_liquidacion || id_liquidacion,
      estado: row?.estado,
    });
  } catch (err) {
    console.error('updateLiquidacion:', err);
    return res.status(400).json({
      Codigo: 0,
      Mensaje: err?.sqlMessage || err?.message || 'Error al actualizar.',
    });
  }
};

/**
 * POST /api/gestion/liquidation-courts/anular
 */
const anularLiquidacion = async (req, res) => {
  try {
    if (!requireAdmin(req, res)) return;

    const id_liquidacion = toInt(req.body?.id_liquidacion);
    if (!id_liquidacion) {
      return res
        .status(400)
        .json({ Codigo: 0, Mensaje: 'id_liquidacion es obligatorio.' });
    }

    const results = await queryAsync('CALL SP_ANULAR_LIQUIDACION_CORTE(?)', [
      id_liquidacion,
    ]);
    const row = Array.isArray(results?.[0]) ? results[0][0] : results?.[0];

    return res.status(200).json({
      Codigo: Number(row?.Codigo) === 1 ? 1 : 0,
      Mensaje: row?.Mensaje || 'Liquidación anulada.',
      id_liquidacion: row?.id_liquidacion || id_liquidacion,
      estado: row?.estado ?? 3,
    });
  } catch (err) {
    console.error('anularLiquidacion:', err);
    return res.status(400).json({
      Codigo: 0,
      Mensaje: err?.sqlMessage || err?.message || 'Error al anular.',
    });
  }
};

/**
 * POST /api/gestion/liquidation-courts/delete
 */
const deleteLiquidacion = async (req, res) => {
  try {
    if (!requireAdmin(req, res)) return;

    const id_liquidacion = toInt(req.body?.id_liquidacion);
    if (!id_liquidacion) {
      return res
        .status(400)
        .json({ Codigo: 0, Mensaje: 'id_liquidacion es obligatorio.' });
    }

    const results = await queryAsync('CALL SP_ELIMINAR_LIQUIDACION_CORTE(?)', [
      id_liquidacion,
    ]);
    const row = Array.isArray(results?.[0]) ? results[0][0] : results?.[0];

    return res.status(200).json({
      Codigo: Number(row?.Codigo) === 1 ? 1 : 0,
      Mensaje: row?.Mensaje || 'Liquidación eliminada.',
      id_liquidacion: row?.id_liquidacion || id_liquidacion,
    });
  } catch (err) {
    console.error('deleteLiquidacion:', err);
    return res.status(400).json({
      Codigo: 0,
      Mensaje: err?.sqlMessage || err?.message || 'Error al eliminar.',
    });
  }
};

/**
 * POST /api/gestion/liquidation-courts/finalizar
 * Pasa En proceso → Completado (admin o perfiles con edición de liquidación).
 */
const finalizarLiquidacion = async (req, res) => {
  try {
    const idPerfil = toInt(req.user?.id_perfil);
    if (![1, 2, 4, 10].includes(idPerfil || 0)) {
      return res.status(403).json({
        Codigo: 0,
        Mensaje: 'No tiene permiso para finalizar liquidaciones.',
      });
    }

    const id_liquidacion = toInt(req.body?.id_liquidacion);
    if (!id_liquidacion) {
      return res
        .status(400)
        .json({ Codigo: 0, Mensaje: 'id_liquidacion es obligatorio.' });
    }

    const results = await queryAsync('CALL SP_FINALIZAR_LIQUIDACION_CORTE(?)', [
      id_liquidacion,
    ]);
    const row = Array.isArray(results?.[0]) ? results[0][0] : results?.[0];

    return res.status(200).json({
      Codigo: Number(row?.Codigo) === 1 ? 1 : 0,
      Mensaje: row?.Mensaje || 'Liquidación finalizada.',
      id_liquidacion: row?.id_liquidacion || id_liquidacion,
      estado: row?.estado ?? 2,
    });
  } catch (err) {
    console.error('finalizarLiquidacion:', err);
    return res.status(400).json({
      Codigo: 0,
      Mensaje: err?.sqlMessage || err?.message || 'Error al finalizar.',
    });
  }
};

module.exports = {
  consultLiquidaciones,
  getLiquidacionDetail,
  updateLiquidacion,
  anularLiquidacion,
  deleteLiquidacion,
  finalizarLiquidacion,
  runInTransaction,
};
