/* Spanish dictionary — pro-estimate (internal builder).
   Reuses est.* / estimate.* keys from i18n/es/estimate.js (loaded alongside)
   and common.* from common.js; only pro.* keys live here. */
window.__I18N = window.__I18N || {};
Object.assign(window.__I18N, {
    "pro.header.label": "Constructor de Estimados Pro · Interno",

    "pro.action.new": "Nuevo",
    "pro.action.save": "Guardar Borrador",
    "pro.action.logCrm": "Enviar al CRM",
    "pro.action.print": "Imprimir / PDF",

    "pro.client.title": "Cliente y proyecto",
    "pro.client.name": "Nombre del cliente",
    "pro.client.phone": "Teléfono",
    "pro.client.address": "Dirección de la propiedad",
    "pro.client.email": "Correo",
    "pro.client.preparedBy": "Preparado por",

    "pro.scope.title": "Alcance",
    "pro.scope.services": "Servicios en este estimado",
    "pro.scope.interior": "Ambientes interiores",
    "pro.scope.intCondition": "Condición interior",
    "pro.scope.exterior": "Exterior",
    "pro.scope.measuredSiding": "Pies² de siding medidos (opcional)",
    "pro.scope.sidingFallback": "Si el campo de pies² medidos está vacío, se usa el preset de tamaño de abajo.",
    "pro.scope.extCondition": "Condición exterior",
    "pro.scope.cabinets": "Gabinetes",
    "pro.scope.cabCondition": "Condición de gabinetes",
    "pro.scope.addons": "Extras",

    "pro.rates.title": "Tarifas (tu precio)",
    "pro.rates.help": "Los cambios se guardan solo en este navegador y se aplican sobre los valores por defecto. Deja un campo vacío para volver al valor por defecto.",
    "pro.rates.customFlag": "Tarifas personalizadas activas",
    "pro.rates.saveBtn": "Guardar tarifas",
    "pro.rates.resetBtn": "Restablecer",
    "pro.rates.exportBtn": "Exportar JSON",
    "pro.rates.importBtn": "Importar JSON",
    "pro.rates.saved": "Tarifas guardadas en este navegador.",
    "pro.rates.reset": "Tarifas restablecidas a los valores por defecto.",
    "pro.rates.imported": "Tarifas importadas.",
    "pro.rates.badJson": "No se pudo interpretar ese JSON.",

    "pro.drafts.title": "Borradores guardados",
    "pro.drafts.empty": "Aún no hay borradores guardados.",
    "pro.drafts.noName": "Sin nombre",
    "pro.drafts.load": "Cargar",
    "pro.drafts.duplicate": "Duplicar",
    "pro.drafts.delete": "Eliminar",
    "pro.drafts.saved": "Borrador guardado.",
    "pro.drafts.loaded": "Borrador cargado.",
    "pro.drafts.duplicated": "Duplicado.",
    "pro.drafts.deleted": "Borrador eliminado.",

    "pro.results.title": "Estimado en vivo",
    "pro.results.empty": "Agrega un servicio y su alcance para ver el estimado.",
    "pro.rooms.max": "Límite de ambientes alcanzado.",
    "pro.new.done": "Comenzaste un estimado nuevo.",
    "pro.print.empty": "Agrega alcance antes de imprimir.",
    "pro.doc.preparedBy": "Preparado por",

    "pro.crm.sent": "Enviado al CRM.",
    "pro.crm.failed": "Falló el POST al CRM — revisa la consola.",
    "pro.crm.stub": "Webhook no configurado — payload en la consola."
});
