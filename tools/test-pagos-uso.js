// Comprueba la fecha que propone "Registrar pago" y el grupo de uso de cada salon.
// Ejecutar:  node tools/test-pagos-uso.js

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'super-admin.js'), 'utf8');
const trozo = (desde, hasta) => {
    const a = source.indexOf(desde);
    const b = source.indexOf(hasta, a);
    assert.ok(a !== -1 && b > a, `No se encontro el trozo "${desde}" en super-admin.js`);
    return source.slice(a, b);
};

const contexto = {
    FECHA_CORTE_COBRO: '2026-07-19',
    PRECIO_MENSUAL: 1000,
    actividadPorNegocio: {},
    actividadReservasCargada: true,
    verificadosLocal: [],
    auditoria: {},
    window: {},
};
contexto.window.obtenerAuditoriaComercial = id => contexto.auditoria[id] || null;
vm.createContext(contexto);
// Codigo real del panel, no una copia.
vm.runInContext(trozo('// Igual que parseFechaLocal', 'function calcularCobros'), contexto);
vm.runInContext(trozo('function _fechaCorta', 'function _filaCobro'), contexto);
vm.runInContext(trozo('// ==================== FECHA DEL SIGUIENTE PAGO', '// ==================== FIN FECHA DEL SIGUIENTE PAGO'), contexto);
vm.runInContext(trozo('function avisoEstadoPago', '// ==================== FIN AVISO DE ESTADO'), contexto);
vm.runInContext(trozo('function resumenUsoSalon', 'window.resumenUsoSalon'), contexto);
vm.runInContext(trozo('// ==================== USO DE LA APP', '// ==================== FIN USO DE LA APP')
    + '\nthis.grupoUso = grupoUso; this.resumenGruposUso = resumenGruposUso; this.claseLimpieza = claseLimpieza;', contexto);

const { fechaSiguientePago, montoSugeridoPago, grupoUso, resumenGruposUso } = contexto;
const hoy = new Date(2026, 11, 29); // 29 dic 2026

// --- fecha del siguiente pago ---
// El caso que bloqueo a cinco salones: pago el 24 dic con vencimiento 24 dic.
assert.equal(fechaSiguientePago('2026-12-24', 1, hoy), '2027-01-29', 'vencida: cuenta desde hoy');
assert.notEqual(fechaSiguientePago('2026-12-24', 1, hoy), '2026-12-24', 'nunca propone la misma fecha');
assert.equal(fechaSiguientePago('2027-01-05', 1, hoy), '2027-02-05', 'sin vencer: cuenta desde su vencimiento');
assert.equal(fechaSiguientePago('2026-12-29', 1, hoy), '2027-01-29', 'vence hoy');
assert.equal(fechaSiguientePago('2027-01-05', 3, hoy), '2027-04-05', 'tres meses');
assert.equal(fechaSiguientePago('2027-01-05', 12, hoy), '2028-01-05', 'un año');
assert.equal(fechaSiguientePago('', 1, hoy), '2027-01-29', 'sin fecha: desde hoy');
assert.equal(fechaSiguientePago('2026-05-16', 1, hoy), '2027-01-29', 'fecha heredada: desde hoy');
assert.equal(fechaSiguientePago('2027-01-31', 1, hoy), '2027-02-28', 'fin de mes no se desborda');
assert.equal(fechaSiguientePago('2026-10-24 14:05:29.948985+00', 1, hoy), '2027-01-29', 'fecha con hora');

// --- monto sugerido ---
assert.equal(montoSugeridoPago({ monto_ultimo_pago: '1500.00' }), 1500, 'quien paga 1500 sigue en 1500');
assert.equal(montoSugeridoPago({ monto_ultimo_pago: '1000.00' }), 1000);
assert.equal(montoSugeridoPago({ monto_ultimo_pago: null }), 1000, 'sin pago previo: precio del panel');
assert.equal(montoSugeridoPago({ monto_ultimo_pago: 700 }), 1000, 'un pago rebajado no es referencia');
assert.equal(montoSugeridoPago({ monto_ultimo_pago: 3000 }), 1000, 'un pago de varios meses no es referencia');
assert.equal(montoSugeridoPago({ monto_ultimo_pago: 1500 }, 3), 4500, 'tres meses, sin descuento');
assert.equal(montoSugeridoPago(undefined), 1000);

// --- un pago deja activo el salon, este como este ---
const { avisoEstadoPago } = contexto;
assert.equal(avisoEstadoPago({ estado_suscripcion: 'activa' }), '', 'activo: no hay nada que avisar');
assert.match(avisoEstadoPago({ estado_suscripcion: 'trial' }), /en prueba.*queda activo/);
assert.match(avisoEstadoPago({ estado_suscripcion: 'suspendida' }), /suspendido.*queda activo/);
assert.match(avisoEstadoPago({ estado_suscripcion: 'inactiva' }), /de baja.*queda activo/);
assert.equal(avisoEstadoPago(undefined), '');
// Los botones viejos no pueden volver: anotaban un pago sin preguntar.
assert.ok(!/activarDesdeTrial|reactivarNegocio/.test(source), 'Activar y Reactivar ya no existen');
assert.equal((source.match(/>Registrar pago<\/button>/g) || []).length, 1, 'un solo boton de cobro, el de botonRegistrarPago');

// --- grupo de uso (fechas relativas a hoy de verdad: diasHastaPago usa el reloj) ---
const ahora = new Date();
const enDias = n => {
    const d = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const salon = (id, estado, fecha, r30, r90, total, extra = {}) => {
    contexto.actividadPorNegocio[id] = { reservas_30: r30, reservas_90: r90, reservas_total: total, ...extra };
    return { id, estado_suscripcion: estado, proximo_pago: fecha };
};
const casos = [
    [salon('a', 'activa', enDias(10), 20, 60, 300), 'paga_usa'],
    [salon('b', 'activa', enDias(10), 0, 5, 40), 'paga_no_usa'],
    [salon('c', 'trial', enDias(5), 2, 2, 2), 'prueba'],
    [salon('d', 'trial', enDias(-60), 198, 500, 700), 'usa_sin_pagar'],   // prueba terminada, sigue usando
    [salon('e', 'activa', enDias(-5), 20, 60, 300), 'usa_sin_pagar'],     // plan vencido, sigue usando
    [salon('f', 'activa', enDias(0), 20, 60, 300), 'usa_sin_pagar'],      // vence hoy = ya bloqueado
    [salon('g', 'activa', '2026-05-16', 62, 180, 900), 'usa_sin_pagar'],  // fecha heredada: no cuenta como al dia
    [salon('h', null, null, 22, 60, 200), 'usa_sin_pagar'],               // sin suscripcion
    [salon('i', 'trial', enDias(-40), 0, 7, 7), 'dormida'],
    [salon('j', 'activa', enDias(-200), 0, 0, 55), 'se_fue'],
    [salon('k', 'trial', enDias(-200), 0, 0, 0), 'nunca'],
    // Chabe Nails Cafe (29-12-2026): 0 citas creadas en 30 dias, pero con cita ayer y manana.
    [salon('l', 'activa', enDias(-68), 0, 0, 246, { ultima_cita: enDias(-1), citas_futuras: 6 }), 'usa_sin_pagar'],
    [salon('m', 'activa', enDias(10), 0, 0, 80, { citas_futuras: 2 }), 'paga_usa'],          // solo citas agendadas
    [salon('n', 'activa', enDias(10), 0, 0, 80, { ultima_cita: enDias(-12) }), 'paga_usa'],  // atendio hace 12 dias
    [salon('o', 'trial', enDias(-90), 0, 0, 30, { ultima_cita: enDias(-50) }), 'dormida'],   // ultima cita hace 50 dias
    [salon('p', 'trial', enDias(-300), 0, 0, 30, { ultima_cita: enDias(-120) }), 'se_fue'],
];
casos.forEach(([n, esperado]) => assert.equal(grupoUso(n), esperado, `salon ${n.id}`));

const resumen = resumenGruposUso(casos.map(c => c[0]));
assert.equal(resumen.usa_sin_pagar.salones, 6);
assert.equal(resumen.usa_sin_pagar.citas, 198 + 20 + 20 + 62 + 22);
assert.equal(resumen.paga_usa.salones, 3);
assert.equal(Object.values(resumen).reduce((t, g) => t + g.salones, 0), casos.length, 'cada salon cae en un solo grupo');

console.log('OK: fecha del siguiente pago, monto sugerido y grupos de uso');

// --- limpieza: a quien se puede borrar ---
{
    const { claseLimpieza } = contexto;
    const viejo = (id, estado, fecha, total, extra = {}, dias = 100) => ({ ...salon(id, estado, fecha, 0, 0, total, extra), dias_activo: dias });
    assert.equal(claseLimpieza(viejo('z1', 'trial', enDias(-80), 0)), 'limpiar_nunca');
    contexto.verificadosLocal.push('z1');
    assert.equal(claseLimpieza(viejo('z1', 'trial', enDias(-80), 0)), '', 'verificado: nunca entra en la limpieza');
    contexto.verificadosLocal.length = 0;
    assert.equal(claseLimpieza(viejo('z2', 'trial', enDias(-10), 0, {}, 25)), '', 'menos de 30 dias de alta: no se toca');
    assert.equal(claseLimpieza(viejo('z3', 'activa', enDias(12), 0)), '', 'plan al dia: no se toca');
    assert.equal(claseLimpieza(viejo('z4', 'trial', enDias(5), 0)), '', 'prueba vigente: no se toca');
    assert.equal(claseLimpieza({ ...viejo('z5', 'activa', enDias(-90), 0), monto_ultimo_pago: 1000 }), '', 'pago alguna vez: no va a borrar ya');
    assert.equal(claseLimpieza(viejo('z6', 'trial', enDias(-80), 0, { citas_futuras: 1 })), '', 'con cita agendada: no se toca');
    assert.equal(claseLimpieza(viejo('z7', 'trial', enDias(-80), 40, { ultima_cita: enDias(-45) })), 'limpiar_30');
    assert.equal(claseLimpieza(viejo('z8', 'trial', enDias(-80), 40, { ultima_cita: enDias(-61) })), 'limpiar_60');
    assert.equal(claseLimpieza(viejo('z9', 'trial', enDias(-80), 40, { ultima_cita: enDias(-12) })), '', 'cita hace 12 dias: no se toca');
    assert.equal(claseLimpieza({ ...viejo('z10', 'trial', enDias(-80), 0), dias_activo: undefined }), '', 'sin antiguedad conocida: no se toca');
    const guardada = contexto.actividadPorNegocio;
    contexto.actividadPorNegocio = {};
    assert.equal(claseLimpieza({ id: 'z1', estado_suscripcion: 'trial', proximo_pago: enDias(-80), dias_activo: 100 }), '', 'sin actividad cargada nadie es borrable');
    contexto.actividadPorNegocio = guardada;
}
console.log('OK: limpieza de salones sin citas');
