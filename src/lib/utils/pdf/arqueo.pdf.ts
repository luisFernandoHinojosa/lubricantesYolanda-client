import autoTable, { type CellDef, type RowInput } from 'jspdf-autotable';
import type jsPDF from 'jspdf';
import type { ArqueoProducto, ArqueoSemanalReportData } from '$lib/interfaces/reporte.interface';
import {
	createPdfDoc,
	addPdfHeader,
	addPdfFooter,
	addSectionTitle,
	addKpiRow,
	addPdfTable,
	ensurePageSpace,
	pageW,
	MARGIN,
	PDF_COLORS
} from './pdfBase';

export interface ArqueoPdfOptions {
	/** Solo los productos que tuvieron movimiento en el período */
	soloConMovimiento?: boolean;
	/** 'print' abre el diálogo de impresión; 'download' descarga el archivo */
	modo?: 'download' | 'print';
}

const fmtBs = (val: number): string =>
	new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(val || 0);

const fmtQty = (val: number): string =>
	new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(val || 0);

/** Cantidad con signo, para ajustes y traslados; vacío si es 0 */
const fmtSigned = (val: number): string => (val ? `${val > 0 ? '+' : ''}${fmtQty(val)}` : '-');

/** Cantidad o guion si es 0 (la hoja se lee mejor) */
const fmtOrDash = (val: number): string => (val ? fmtQty(val) : '-');

const fmtFecha = (iso: string): string => {
	const [y, m, d] = iso.split('-');
	return `${d}/${m}/${y}`;
};

const fmtFechaHora = (iso: string | null): string =>
	iso
		? new Date(iso).toLocaleString('es-BO', {
				timeZone: 'America/La_Paz',
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit'
			})
		: '-';

const lastY = (doc: jsPDF): number =>
	(doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

const METODO_LABEL: Record<string, string> = {
	EFECTIVO: 'Efectivo',
	TARJETA: 'Tarjeta',
	CHEQUE: 'Cheque',
	VALES: 'Vales',
	OTROS: 'Otros',
	QR: 'QR / Transferencia',
	DEPOSITO: 'Depósito'
};

// ─── Tabla de dos columnas (concepto / monto) en una mitad de la hoja ─────────
function addConceptTable(
	doc: jsPDF,
	opts: {
		title: string;
		rows: [string, string][];
		startY: number;
		side: 'left' | 'right';
		headColor: [number, number, number];
		totalRow?: [string, string];
	}
): number {
	const gap = 6;
	const half = (pageW(doc) - MARGIN * 2 - gap) / 2;
	const left = opts.side === 'left' ? MARGIN : MARGIN + half + gap;

	autoTable(doc, {
		head: [[opts.title, 'Monto']],
		body: opts.rows,
		foot: opts.totalRow ? [opts.totalRow] : undefined,
		startY: opts.startY,
		margin: { left },
		tableWidth: half,
		styles: {
			font: 'helvetica',
			fontSize: 8,
			cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 },
			lineColor: PDF_COLORS.border,
			lineWidth: 0.2,
			textColor: PDF_COLORS.dark
		},
		headStyles: { fillColor: opts.headColor, textColor: PDF_COLORS.white, fontStyle: 'bold' },
		footStyles: { fillColor: PDF_COLORS.dark, textColor: PDF_COLORS.white, fontStyle: 'bold' },
		columnStyles: { 1: { halign: 'right', cellWidth: 38 } },
		alternateRowStyles: { fillColor: PDF_COLORS.light },
		didParseCell: (hook) => {
			if (hook.section !== 'body') {
				if (hook.column.index === 1) hook.cell.styles.halign = 'right';
			}
		}
	});

	return lastY(doc);
}

// ─── Hoja de conteo físico ────────────────────────────────────────────────────
function addHojaConteo(doc: jsPDF, productos: ArqueoProducto[], y: number): number {
	const conTraslados = productos.some((p) => p.traslados !== 0);

	const head = [
		'#',
		'Código',
		'Producto',
		'Und.',
		'Stock inicial',
		'Ingresos',
		'Ventas',
		'Dev./Anul.',
		'Ajustes',
		...(conTraslados ? ['Traslados'] : []),
		'Stock final sistema',
		'Conteo físico',
		'Diferencia',
		'Observación'
	];
	const nCols = head.length;
	const colFinal = head.indexOf('Stock final sistema');
	const colConteo = colFinal + 1;

	const body: RowInput[] = [];
	let categoriaActual = '';
	let n = 0;

	for (const p of productos) {
		if (p.categoria !== categoriaActual) {
			categoriaActual = p.categoria;
			body.push([
				{
					content: categoriaActual.toUpperCase(),
					colSpan: nCols,
					styles: {
						fillColor: PDF_COLORS.primaryLight,
						textColor: PDF_COLORS.primary,
						fontStyle: 'bold',
						fontSize: 7.5
					}
				} as CellDef
			]);
		}
		n++;
		body.push([
			String(n),
			p.codigo || '-',
			p.nombre,
			p.unidad,
			fmtQty(p.stock_inicial),
			fmtOrDash(p.ingresos),
			fmtOrDash(p.ventas),
			fmtOrDash(p.devoluciones + p.anulaciones),
			fmtSigned(p.ajustes),
			...(conTraslados ? [fmtSigned(p.traslados)] : []),
			{ content: fmtQty(p.stock_final), styles: { fontStyle: 'bold' } } as CellDef,
			'',
			'',
			''
		]);
	}

	const total = (campo: keyof ArqueoProducto) =>
		productos.reduce((acc, p) => acc + (p[campo] as number), 0);

	const foot: RowInput[] = [
		[
			{ content: `TOTAL (${productos.length} productos)`, colSpan: 4 } as CellDef,
			fmtQty(total('stock_inicial')),
			fmtQty(total('ingresos')),
			fmtQty(total('ventas')),
			fmtQty(total('devoluciones') + total('anulaciones')),
			fmtSigned(total('ajustes')),
			...(conTraslados ? [fmtSigned(total('traslados'))] : []),
			fmtQty(total('stock_final')),
			'',
			'',
			''
		]
	];

	const numCols: Record<number, { halign: 'right' | 'center'; cellWidth?: number }> = {};
	for (let i = 4; i <= colFinal; i++) numCols[i] = { halign: 'right' };

	autoTable(doc, {
		head: [head],
		body,
		foot,
		startY: y,
		margin: { left: MARGIN, right: MARGIN, top: 14, bottom: 16 },
		showHead: 'everyPage',
		showFoot: 'lastPage',
		rowPageBreak: 'avoid',
		styles: {
			font: 'helvetica',
			fontSize: 7.5,
			cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 },
			lineColor: [180, 180, 180],
			lineWidth: 0.2,
			textColor: PDF_COLORS.dark,
			valign: 'middle'
		},
		headStyles: {
			fillColor: PDF_COLORS.dark,
			textColor: PDF_COLORS.white,
			fontStyle: 'bold',
			fontSize: 7,
			halign: 'center'
		},
		footStyles: {
			fillColor: PDF_COLORS.light,
			textColor: PDF_COLORS.dark,
			fontStyle: 'bold',
			halign: 'right'
		},
		columnStyles: {
			0: { halign: 'center', cellWidth: 8 },
			1: { cellWidth: 25, fontSize: 7 },
			2: { cellWidth: 'auto' },
			3: { halign: 'center', cellWidth: 11 },
			...numCols,
			[colFinal]: { halign: 'right', cellWidth: 19, fillColor: [249, 250, 251] },
			[colConteo]: { cellWidth: 20 },
			[colConteo + 1]: { cellWidth: 18 },
			[colConteo + 2]: { cellWidth: 32 }
		}
	});

	return lastY(doc) + 8;
}

// ─── Bloque de firmas ─────────────────────────────────────────────────────────
function addFirmas(doc: jsPDF, y: number): void {
	y = ensurePageSpace(doc, y, 40);
	const labels = ['Responsable del conteo', 'Encargado de caja', 'Revisado / Aprobado por'];
	const width = (pageW(doc) - MARGIN * 2) / labels.length;
	const lineY = y + 22;

	doc.setFontSize(7.5);
	doc.setTextColor(...PDF_COLORS.medium);
	doc.setFont('helvetica', 'normal');
	doc.text('Fecha y hora del conteo: ____ / ____ / ________     ____ : ____', MARGIN, y + 4);

	labels.forEach((label, i) => {
		const x = MARGIN + i * width;
		doc.setDrawColor(...PDF_COLORS.dark);
		doc.setLineWidth(0.3);
		doc.line(x + 8, lineY, x + width - 8, lineY);
		doc.setFont('helvetica', 'bold');
		doc.setTextColor(...PDF_COLORS.dark);
		doc.text(label.toUpperCase(), x + width / 2, lineY + 4.5, { align: 'center' });
		doc.setFont('helvetica', 'normal');
		doc.setTextColor(...PDF_COLORS.medium);
		doc.text('Nombre y firma', x + width / 2, lineY + 8.5, { align: 'center' });
	});
}

// ─── Documento completo ───────────────────────────────────────────────────────
export function buildArqueoSemanalPdf(
	data: ArqueoSemanalReportData,
	soloConMovimiento = false
): jsPDF {
	const doc = createPdfDoc('landscape');
	const { periodo, resumen_inventario: inv, caja, control } = data;

	let y = addPdfHeader(doc, {
		reportTitle: 'Arqueo Semanal de Inventario y Caja',
		reportSubtitle: data.sucursal ? `Sucursal: ${data.sucursal}` : 'Todas las sucursales',
		desde: fmtFecha(periodo.desde),
		hasta: fmtFecha(periodo.hasta)
	});

	// ── 1. Resumen de inventario ──────────────────────────────────────────────
	y = addSectionTitle(doc, y, 'Movimiento de inventario del período (unidades base)');
	y = addKpiRow(doc, y, [
		{ label: 'Stock inicial', value: fmtQty(inv.unidades_inicial), color: PDF_COLORS.light },
		{
			label: 'Ingresos (compras)',
			value: `+${fmtQty(inv.unidades_ingresadas)}`,
			color: PDF_COLORS.successLight,
			textColor: PDF_COLORS.success
		},
		{
			label: 'Vendido',
			value: `-${fmtQty(inv.unidades_vendidas)}`,
			color: PDF_COLORS.primaryLight,
			textColor: PDF_COLORS.primary
		},
		{
			label: 'Devol. / Anulaciones',
			value: `+${fmtQty(inv.unidades_devueltas)}`,
			color: PDF_COLORS.infoLight,
			textColor: PDF_COLORS.info
		},
		{
			label: 'Ajustes / Traslados',
			value: fmtSigned(inv.unidades_ajustadas + inv.unidades_trasladadas).replace(/^-$/, '0'),
			color: PDF_COLORS.warningLight,
			textColor: PDF_COLORS.warning
		},
		{
			label: 'Stock final',
			value: fmtQty(inv.unidades_final),
			color: PDF_COLORS.dark,
			textColor: PDF_COLORS.white
		}
	]);
	y = addKpiRow(doc, y - 2, [
		{ label: 'Valor inventario inicial (costo)', value: fmtBs(inv.valor_inicial) },
		{ label: 'Valor inventario final (costo)', value: fmtBs(inv.valor_final) },
		{ label: 'Productos con movimiento', value: String(inv.productos_con_movimiento) },
		{
			label: 'Productos bajo stock mínimo',
			value: String(inv.productos_bajo_minimo),
			color: inv.productos_bajo_minimo > 0 ? PDF_COLORS.warningLight : PDF_COLORS.light,
			textColor: inv.productos_bajo_minimo > 0 ? PDF_COLORS.warning : PDF_COLORS.dark
		}
	]);

	// ── 2. Caja y control ─────────────────────────────────────────────────────
	y = ensurePageSpace(doc, y, 70);
	y = addSectionTitle(doc, y, 'Resumen de caja y control');

	const metodos = Object.entries(caja.por_metodo)
		.filter(([k, v]) => v !== 0 || k === 'EFECTIVO')
		.map(([k, v]) => [`   Cobrado en ${METODO_LABEL[k] ?? k}`, fmtBs(v)] as [string, string]);

	const yCaja = addConceptTable(doc, {
		title: 'Flujo de caja',
		startY: y,
		side: 'left',
		headColor: PDF_COLORS.success,
		rows: [
			[`Ventas del período (${caja.cantidad_ventas})`, fmtBs(caja.total_ventas)],
			...metodos,
			['(+) Diferencia cobrada en cambios', fmtBs(caja.diferencia_cambios)],
			['(-) Devoluciones reembolsadas', fmtBs(-caja.devoluciones)],
			['(+) Otros ingresos', fmtBs(caja.otros_ingresos)],
			['(-) Egresos / gastos', fmtBs(-caja.egresos)]
		],
		totalRow: ['BALANCE NETO', fmtBs(caja.balance_neto)]
	});

	const yControl = addConceptTable(doc, {
		title: 'Control',
		startY: y,
		side: 'right',
		headColor: PDF_COLORS.warning,
		rows: [
			['Importe vendido antes de descuentos', fmtBs(caja.subtotal)],
			['Descuentos otorgados', fmtBs(control.descuentos_otorgados)],
			[`Ventas anuladas (${control.anuladas.cantidad})`, fmtBs(control.anuladas.valor_total)],
			[
				`Devoluciones / cambios (${control.devoluciones.cantidad})`,
				fmtBs(control.devoluciones.monto)
			],
			['Valor de inventario: variación', fmtBs(inv.valor_final - inv.valor_inicial)]
		]
	});

	y = Math.max(yCaja, yControl) + 8;

	// ── 3. Sesiones de caja ───────────────────────────────────────────────────
	if (data.sesiones_caja.length > 0) {
		y = ensurePageSpace(doc, y, 40);
		y = addSectionTitle(doc, y, `Sesiones de caja (${data.sesiones_caja.length})`);
		y = addPdfTable(doc, {
			head: [
				[
					'Apertura',
					'Cierre',
					'Cajero',
					'Estado',
					'Ventas',
					'Monto apertura',
					'Teórico',
					'Declarado',
					'Diferencia'
				]
			],
			body: data.sesiones_caja.map((s) => [
				fmtFechaHora(s.fecha_apertura),
				fmtFechaHora(s.fecha_cierre),
				s.cajero,
				s.estado,
				`${s.cantidad_ventas} · ${fmtBs(s.total_ventas)}`,
				fmtBs(s.monto_apertura),
				fmtBs(s.monto_teorico),
				s.estado === 'CERRADA' ? fmtBs(s.monto_cierre) : '-',
				s.diferencia !== null ? fmtBs(s.diferencia) : '-'
			]),
			startY: y,
			headColor: PDF_COLORS.info
		});
	}

	// ── 4. Hoja de conteo físico (página nueva) ───────────────────────────────
	const productos = soloConMovimiento
		? data.productos.filter((p) => p.tuvo_movimiento)
		: data.productos;

	doc.addPage();
	y = 14;
	y = addSectionTitle(
		doc,
		y,
		`Hoja de conteo físico — ${fmtFecha(periodo.desde)} al ${fmtFecha(periodo.hasta)}${data.sucursal ? ` — ${data.sucursal}` : ''}`
	);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(7);
	doc.setTextColor(...PDF_COLORS.medium);
	// Solo caracteres de la fuente estándar (WinAnsi): '−' o '→' salen deformados
	const nota = doc.splitTextToSize(
		'Stock final = Stock inicial + Ingresos - Ventas + Devol./Anul. ± Ajustes ± Traslados. ' +
			'Anote el conteo físico y la diferencia (Conteo - Stock final). Cantidades en la unidad base de cada producto.',
		pageW(doc) - MARGIN * 2
	);
	doc.text(nota, MARGIN, y - 1);
	y += 3 + (nota.length - 1) * 3;

	if (productos.length === 0) {
		doc.setFontSize(9);
		doc.text('No hay productos para el período seleccionado.', MARGIN, y + 6);
		y += 14;
	} else {
		y = addHojaConteo(doc, productos, y);
	}

	addFirmas(doc, y);

	addPdfFooter(doc);
	return doc;
}

export async function generateArqueoSemanalPdf(
	data: ArqueoSemanalReportData,
	opts: ArqueoPdfOptions = {}
): Promise<void> {
	const { soloConMovimiento = false, modo = 'download' } = opts;
	const doc = buildArqueoSemanalPdf(data, soloConMovimiento);
	const { periodo } = data;

	const nombre = `arqueo-semanal_${periodo.desde}_al_${periodo.hasta}.pdf`;
	if (modo === 'print') {
		doc.autoPrint();
		const url = doc.output('bloburl');
		const ventana = window.open(url, '_blank');
		if (!ventana) doc.save(nombre); // bloqueador de ventanas emergentes: descargar
	} else {
		doc.save(nombre);
	}
}
