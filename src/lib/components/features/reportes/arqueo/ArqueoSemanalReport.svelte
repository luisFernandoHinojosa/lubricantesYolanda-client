<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { reporteService } from '$lib/services/reporte.service';
	import type {
		ArqueoSemanalFilters,
		ArqueoSemanalReportData,
		ArqueoProducto
	} from '$lib/interfaces/reporte.interface';
	import ReportFilterBar from '$lib/components/features/reportes/ReportFilterBar.svelte';
	import { Button } from '$lib/components/ui';
	import {
		ChevronLeftIcon,
		ChevronRightIcon,
		PrinterIcon,
		SearchIcon,
		AlertTriangleIcon,
		PackageIcon,
		KeyIcon,
		WalletIcon
	} from '$lib/icons/outline';
	import { alert, fechaLocal } from '$lib/utils';
	import { generateArqueoSemanalPdf } from '$lib/utils/pdf/arqueo.pdf';

	let loading = $state(false);
	let generandoPdf = $state(false);
	let data = $state<ArqueoSemanalReportData | null>(null);
	let soloConMovimiento = $state(false);
	let busqueda = $state('');

	let filters = $state<ArqueoSemanalFilters>({
		desde: '',
		hasta: '',
		id_sucursal: '',
		id_categoria: ''
	});

	// ── Semanas (lunes a domingo) sobre fechas 'YYYY-MM-DD' ─────────────────
	const toUTC = (iso: string) => {
		const [y, m, d] = iso.split('-').map(Number);
		return new Date(Date.UTC(y, m - 1, d));
	};
	const toIso = (date: Date) => date.toISOString().slice(0, 10);

	function semanaDe(iso: string) {
		const dia = toUTC(iso);
		const desdeLunes = (dia.getUTCDay() + 6) % 7;
		dia.setUTCDate(dia.getUTCDate() - desdeLunes);
		const lunes = toIso(dia);
		dia.setUTCDate(dia.getUTCDate() + 6);
		return { desde: lunes, hasta: toIso(dia) };
	}

	function moverSemana(semanas: number) {
		const base = toUTC(filters.desde || fechaLocal());
		base.setUTCDate(base.getUTCDate() + semanas * 7);
		Object.assign(filters, semanaDe(toIso(base)));
		loadData();
	}

	function semanaActual() {
		Object.assign(filters, semanaDe(fechaLocal()));
		loadData();
	}

	const esSemanaActual = $derived(filters.desde === semanaDe(fechaLocal()).desde);

	async function loadData() {
		try {
			loading = true;
			data = await reporteService.getArqueoSemanalReport(filters);
		} catch (error) {
			console.error('Error loading arqueo semanal report:', error);
			alert('error', 'No se pudo cargar el reporte de arqueo semanal');
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		Object.assign(filters, semanaDe(fechaLocal()));
		loadData();
	});

	async function exportarPdf(modo: 'download' | 'print') {
		if (!data) return;
		try {
			generandoPdf = true;
			await generateArqueoSemanalPdf(data, { soloConMovimiento, modo });
		} catch (e) {
			console.error('Error generando PDF:', e);
			alert('error', 'No se pudo generar el PDF del arqueo');
		} finally {
			generandoPdf = false;
		}
	}

	// ── Formatos ───────────────────────────────────────────────────────────
	const formatCurrency = (val: number) =>
		new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(val || 0);
	const fmtQty = (val: number) =>
		new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 }).format(val || 0);
	const fmtSigned = (val: number) => (val ? `${val > 0 ? '+' : ''}${fmtQty(val)}` : '-');
	const fmtFecha = (iso: string) => iso.split('-').reverse().join('/');
	const fmtFechaHora = (iso: string | null) =>
		iso
			? new Date(iso).toLocaleString('es-BO', {
					timeZone: 'America/La_Paz',
					weekday: 'short',
					day: '2-digit',
					month: '2-digit',
					hour: '2-digit',
					minute: '2-digit'
				})
			: '-';

	const METODO_LABEL: Record<string, string> = {
		EFECTIVO: 'Efectivo',
		TARJETA: 'Tarjeta',
		CHEQUE: 'Cheque',
		VALES: 'Vales',
		OTROS: 'Otros',
		QR: 'QR / Transferencia',
		DEPOSITO: 'Depósito'
	};

	// ── Productos filtrados y agrupados por categoría ──────────────────────
	const productosFiltrados = $derived.by(() => {
		if (!data) return [] as ArqueoProducto[];
		const q = busqueda.trim().toLowerCase();
		return data.productos.filter(
			(p) =>
				(!soloConMovimiento || p.tuvo_movimiento) &&
				(!q ||
					p.nombre.toLowerCase().includes(q) ||
					p.codigo.toLowerCase().includes(q) ||
					p.marca.toLowerCase().includes(q))
		);
	});

	const grupos = $derived.by(() => {
		// Los productos ya vienen ordenados por categoría desde el backend
		const lista: [string, ArqueoProducto[]][] = [];
		for (const p of productosFiltrados) {
			const ultimo = lista[lista.length - 1];
			if (ultimo && ultimo[0] === p.categoria) ultimo[1].push(p);
			else lista.push([p.categoria, [p]]);
		}
		return lista;
	});

	const conTraslados = $derived(data?.productos.some((p) => p.traslados !== 0) ?? false);

	const metodosCobro = $derived(
		data ? Object.entries(data.caja.por_metodo).filter(([k, v]) => v !== 0 || k === 'EFECTIVO') : []
	);
</script>

<div class="flex flex-col gap-8">
	<ReportFilterBar
		bind:desde={filters.desde}
		bind:hasta={filters.hasta}
		bind:id_sucursal={filters.id_sucursal}
		bind:id_categoria={filters.id_categoria}
		showCategory
		onFilter={loadData}
		onDownloadPdf={() => exportarPdf('download')}
		{loading}
		downloadingPdf={generandoPdf}
	/>

	<!-- Navegación por semana + impresión -->
	<div
		class="flex flex-col gap-4 rounded-3xl border border-light-four bg-light-one p-4 shadow-sm md:flex-row md:items-center md:justify-between"
	>
		<div class="flex items-center gap-2">
			<Button
				variant="outline"
				size="sm"
				class="rounded-xl"
				onclick={() => moverSemana(-1)}
				disabled={loading}
			>
				{#snippet leftIcon()}<ChevronLeftIcon class="size-4" />{/snippet}
				Semana anterior
			</Button>
			<Button
				variant={esSemanaActual ? 'primary' : 'outline'}
				size="sm"
				class="rounded-xl"
				onclick={semanaActual}
				disabled={loading}
			>
				Esta semana
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="rounded-xl"
				onclick={() => moverSemana(1)}
				disabled={loading}
			>
				Semana siguiente
				{#snippet rightIcon()}<ChevronRightIcon class="size-4" />{/snippet}
			</Button>
		</div>

		<div class="flex flex-wrap items-center gap-4">
			<label
				class="flex cursor-pointer items-center gap-2 text-xs font-bold text-light-black/70 uppercase"
			>
				<input type="checkbox" bind:checked={soloConMovimiento} class="size-4 accent-red-600" />
				Solo productos con movimiento
			</label>
			<Button
				variant="primary"
				size="sm"
				class="rounded-xl"
				onclick={() => exportarPdf('print')}
				disabled={!data || loading || generandoPdf}
			>
				{#snippet leftIcon()}<PrinterIcon class="size-4" />{/snippet}
				Imprimir arqueo
			</Button>
		</div>
	</div>

	{#if data}
		{@const inv = data.resumen_inventario}
		<!-- Encabezado del período -->
		<div class="flex flex-col gap-1" in:fade>
			<span class="text-[10px] font-black tracking-widest text-red-600 uppercase">
				Arqueo del período
			</span>
			<h2 class="text-xl font-black tracking-tight text-light-black">
				{fmtFecha(data.periodo.desde)} al {fmtFecha(data.periodo.hasta)}
				<span class="text-sm font-bold text-light-black/40">
					· {data.sucursal ?? 'Todas las sucursales'}
				</span>
			</h2>
		</div>

		<!-- Ecuación del inventario -->
		<div class="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6" in:fade>
			{#each [{ label: 'Stock inicial', value: fmtQty(inv.unidades_inicial), sub: formatCurrency(inv.valor_inicial), cls: 'text-light-black', bg: 'bg-light-one' }, { label: 'Ingresos (compras)', value: `+${fmtQty(inv.unidades_ingresadas)}`, sub: 'Entradas al inventario', cls: 'text-emerald-600', bg: 'bg-emerald-50/50' }, { label: 'Vendido', value: `-${fmtQty(inv.unidades_vendidas)}`, sub: formatCurrency(inv.importe_vendido), cls: 'text-red-600', bg: 'bg-red-50/50' }, { label: 'Devol. / Anulaciones', value: `+${fmtQty(inv.unidades_devueltas)}`, sub: 'Reingresos', cls: 'text-blue-600', bg: 'bg-blue-50/50' }, { label: 'Ajustes / Traslados', value: fmtSigned(inv.unidades_ajustadas + inv.unidades_trasladadas).replace(/^-$/, '0'), sub: 'Correcciones manuales', cls: 'text-orange-600', bg: 'bg-orange-50/50' }, { label: 'Stock final', value: fmtQty(inv.unidades_final), sub: formatCurrency(inv.valor_final), cls: 'text-light-black', bg: 'bg-light-one ring-2 ring-light-black/10' }] as kpi (kpi.label)}
				<div
					class="flex flex-col gap-1 rounded-3xl border border-light-four p-5 shadow-sm {kpi.bg}"
				>
					<span class="text-[10px] font-black tracking-widest text-light-black/50 uppercase">
						{kpi.label}
					</span>
					<span class="text-2xl font-black tracking-tighter {kpi.cls}">{kpi.value}</span>
					<span class="text-[10px] font-bold text-light-black/40 uppercase">{kpi.sub}</span>
				</div>
			{/each}
		</div>

		{#if inv.productos_bajo_minimo > 0 || inv.productos_stock_negativo > 0}
			<div
				class="flex items-start gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800"
				in:fade
			>
				<AlertTriangleIcon class="mt-0.5 size-5 shrink-0" />
				<div>
					{#if inv.productos_bajo_minimo > 0}
						<p>
							<b>{inv.productos_bajo_minimo}</b> producto(s) terminan la semana en o por debajo de su
							stock mínimo (resaltados en la tabla).
						</p>
					{/if}
					{#if inv.productos_stock_negativo > 0}
						<p>
							<b>{inv.productos_stock_negativo}</b> producto(s) muestran stock negativo: revisar ajustes
							o movimientos registrados.
						</p>
					{/if}
				</div>
			</div>
		{/if}

		<!-- Caja y control -->
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-2" in:fade>
			<div
				class="flex flex-col gap-4 rounded-3xl border border-light-four bg-light-one p-6 shadow-sm"
			>
				<div class="flex items-center gap-3 border-b border-light-four pb-3">
					<div class="rounded-lg bg-emerald-100 p-2 text-emerald-600">
						<WalletIcon class="size-5" />
					</div>
					<h3 class="text-sm font-black tracking-tight text-light-black uppercase">
						Flujo de caja
					</h3>
				</div>
				<table class="w-full text-sm">
					<tbody class="divide-y divide-light-four">
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">
								Ventas del período ({data.caja.cantidad_ventas})
							</td>
							<td class="py-2.5 text-right font-bold text-light-black">
								{formatCurrency(data.caja.total_ventas)}
							</td>
						</tr>
						{#each metodosCobro as [metodo, monto] (metodo)}
							<tr>
								<td class="py-2 pl-4 text-xs text-light-black/60"
									>Cobrado en {METODO_LABEL[metodo] ?? metodo}</td
								>
								<td class="py-2 text-right text-xs font-bold text-light-black/70"
									>{formatCurrency(monto)}</td
								>
							</tr>
						{/each}
						{#if data.caja.diferencia_cambios !== 0}
							<tr>
								<td class="py-2.5 font-medium text-light-black/70"
									>(+) Diferencia cobrada en cambios</td
								>
								<td class="py-2.5 text-right font-bold text-emerald-600">
									{formatCurrency(data.caja.diferencia_cambios)}
								</td>
							</tr>
						{/if}
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">(−) Devoluciones reembolsadas</td>
							<td class="py-2.5 text-right font-bold text-red-600">
								-{formatCurrency(data.caja.devoluciones)}
							</td>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">(+) Otros ingresos</td>
							<td class="py-2.5 text-right font-bold text-blue-600">
								{formatCurrency(data.caja.otros_ingresos)}
							</td>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">(−) Egresos / gastos</td>
							<td class="py-2.5 text-right font-bold text-orange-600">
								-{formatCurrency(data.caja.egresos)}
							</td>
						</tr>
						<tr class="bg-light-four/40">
							<td class="px-2 py-3 font-black text-light-black uppercase">Balance neto</td>
							<td class="px-2 py-3 text-right text-lg font-black text-light-black">
								{formatCurrency(data.caja.balance_neto)}
							</td>
						</tr>
					</tbody>
				</table>
			</div>

			<div
				class="flex flex-col gap-4 rounded-3xl border border-light-four bg-light-one p-6 shadow-sm"
			>
				<div class="flex items-center gap-3 border-b border-light-four pb-3">
					<div class="rounded-lg bg-orange-100 p-2 text-orange-600">
						<AlertTriangleIcon class="size-5" />
					</div>
					<h3 class="text-sm font-black tracking-tight text-light-black uppercase">Control</h3>
				</div>
				<table class="w-full text-sm">
					<tbody class="divide-y divide-light-four">
						<tr>
							<td class="py-2.5 font-medium text-light-black/70"
								>Importe vendido antes de descuentos</td
							>
							<td class="py-2.5 text-right font-bold text-light-black"
								>{formatCurrency(data.caja.subtotal)}</td
							>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">Descuentos otorgados</td>
							<td class="py-2.5 text-right font-bold text-yellow-600">
								{formatCurrency(data.control.descuentos_otorgados)}
							</td>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">
								Ventas anuladas ({data.control.anuladas.cantidad})
							</td>
							<td class="py-2.5 text-right font-bold text-red-600">
								{formatCurrency(data.control.anuladas.valor_total)}
							</td>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70">
								Devoluciones / cambios ({data.control.devoluciones.cantidad})
							</td>
							<td class="py-2.5 text-right font-bold text-blue-600">
								{formatCurrency(data.control.devoluciones.monto)}
							</td>
						</tr>
						<tr>
							<td class="py-2.5 font-medium text-light-black/70"
								>Variación del valor de inventario</td
							>
							<td class="py-2.5 text-right font-bold text-light-black">
								{formatCurrency(inv.valor_final - inv.valor_inicial)}
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</div>

		<!-- Sesiones de caja -->
		<div
			class="flex flex-col gap-4 rounded-3xl border border-light-four bg-light-one p-6 shadow-sm"
			in:fade
		>
			<div class="flex items-center gap-3 border-b border-light-four pb-3">
				<div class="rounded-lg bg-blue-100 p-2 text-blue-600"><KeyIcon class="size-5" /></div>
				<h3 class="text-sm font-black tracking-tight text-light-black uppercase">
					Sesiones de caja · faltantes y sobrantes
				</h3>
			</div>
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead>
						<tr
							class="border-b border-light-four text-[10px] font-black tracking-widest text-light-black/50 uppercase"
						>
							<th class="px-3 py-3">Apertura</th>
							<th class="px-3 py-3">Cierre</th>
							<th class="px-3 py-3">Cajero</th>
							<th class="px-3 py-3">Estado</th>
							<th class="px-3 py-3 text-right">Ventas</th>
							<th class="px-3 py-3 text-right">Teórico</th>
							<th class="px-3 py-3 text-right">Declarado</th>
							<th class="px-3 py-3 text-right">Diferencia</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-light-four">
						{#each data.sesiones_caja as s (s.id)}
							<tr class="hover:bg-light-four/30">
								<td class="px-3 py-2.5 text-light-black/70">{fmtFechaHora(s.fecha_apertura)}</td>
								<td class="px-3 py-2.5 text-light-black/70">{fmtFechaHora(s.fecha_cierre)}</td>
								<td class="px-3 py-2.5 font-bold text-light-black">{s.cajero}</td>
								<td class="px-3 py-2.5">
									<span
										class="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase {s.estado ===
										'CERRADA'
											? 'bg-light-four text-light-black/70'
											: 'bg-emerald-100 text-emerald-700'}">{s.estado}</span
									>
								</td>
								<td class="px-3 py-2.5 text-right text-light-black/70">
									{s.cantidad_ventas} · {formatCurrency(s.total_ventas)}
								</td>
								<td class="px-3 py-2.5 text-right text-light-black/70"
									>{formatCurrency(s.monto_teorico)}</td
								>
								<td class="px-3 py-2.5 text-right text-light-black/70">
									{s.estado === 'CERRADA' ? formatCurrency(s.monto_cierre) : '-'}
								</td>
								<td
									class="px-3 py-2.5 text-right font-black {s.diferencia === null ||
									s.diferencia === 0
										? 'text-light-black/40'
										: s.diferencia < 0
											? 'text-red-600'
											: 'text-emerald-600'}"
								>
									{#if s.diferencia === null}-{:else}{s.diferencia > 0 ? '+' : ''}{formatCurrency(
											s.diferencia
										)}{/if}
								</td>
							</tr>
						{:else}
							<tr>
								<td colspan="8" class="py-8 text-center text-light-black/40">
									No hay sesiones de caja en el período.
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>

		<!-- Arqueo de inventario por producto -->
		<div
			class="flex flex-col gap-4 rounded-3xl border border-light-four bg-light-one p-6 shadow-sm"
			in:fade
		>
			<div
				class="flex flex-col gap-3 border-b border-light-four pb-3 md:flex-row md:items-center md:justify-between"
			>
				<div class="flex items-center gap-3">
					<div class="rounded-lg bg-red-100 p-2 text-red-600"><PackageIcon class="size-5" /></div>
					<div>
						<h3 class="text-sm font-black tracking-tight text-light-black uppercase">
							Arqueo de inventario por producto
						</h3>
						<p class="text-[10px] font-bold text-light-black/40 uppercase">
							{productosFiltrados.length} productos · cantidades en unidad base
						</p>
					</div>
				</div>
				<div class="relative w-full md:w-72">
					<SearchIcon class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-light-black/40" />
					<input
						type="search"
						bind:value={busqueda}
						placeholder="Buscar producto, código o marca"
						class="w-full rounded-xl border border-light-four bg-white py-2 pr-3 pl-9 text-sm focus:border-red-400 focus:outline-none"
					/>
				</div>
			</div>

			<div class="max-h-[70vh] overflow-auto">
				<table class="w-full text-left text-sm">
					<thead class="sticky top-0 z-10 bg-light-one">
						<tr
							class="border-b border-light-four text-[10px] font-black tracking-widest text-light-black/50 uppercase"
						>
							<th class="px-3 py-3">Producto</th>
							<th class="px-3 py-3 text-center">Und.</th>
							<th class="px-3 py-3 text-right">Stock inicial</th>
							<th class="px-3 py-3 text-right text-emerald-600">Ingresos</th>
							<th class="px-3 py-3 text-right text-red-600">Vendido</th>
							<th class="px-3 py-3 text-right text-blue-600">Devol./Anul.</th>
							<th class="px-3 py-3 text-right text-orange-600">Ajustes</th>
							{#if conTraslados}
								<th class="px-3 py-3 text-right text-purple-600">Traslados</th>
							{/if}
							<th class="border-l border-light-four px-3 py-3 text-right">Stock final</th>
							<th class="px-3 py-3 text-right">Importe vendido</th>
							<th class="px-3 py-3 text-right">Valor final (costo)</th>
						</tr>
					</thead>
					<tbody>
						{#each grupos as [categoria, items] (categoria)}
							<tr class="bg-red-50/60">
								<td
									colspan={conTraslados ? 11 : 10}
									class="px-3 py-2 text-[10px] font-black tracking-widest text-red-700 uppercase"
								>
									{categoria} · {items.length}
								</td>
							</tr>
							{#each items as p (p.id)}
								<tr
									class="border-b border-light-four/60 hover:bg-light-four/30 {p.bajo_minimo
										? 'bg-orange-50/60'
										: ''}"
								>
									<td class="px-3 py-2.5">
										<div class="font-bold text-light-black">{p.nombre}</div>
										<div class="text-[10px] text-light-black/40 uppercase">
											{p.codigo || 'sin código'}{p.marca ? ` · ${p.marca}` : ''}
										</div>
									</td>
									<td class="px-3 py-2.5 text-center text-xs font-bold text-light-black/60"
										>{p.unidad}</td
									>
									<td class="px-3 py-2.5 text-right font-medium text-light-black/80"
										>{fmtQty(p.stock_inicial)}</td
									>
									<td class="px-3 py-2.5 text-right font-medium text-emerald-600">
										{p.ingresos ? `+${fmtQty(p.ingresos)}` : '-'}
									</td>
									<td class="px-3 py-2.5 text-right font-medium text-red-600">
										{p.ventas ? `-${fmtQty(p.ventas)}` : '-'}
									</td>
									<td class="px-3 py-2.5 text-right font-medium text-blue-600">
										{p.devoluciones + p.anulaciones
											? `+${fmtQty(p.devoluciones + p.anulaciones)}`
											: '-'}
									</td>
									<td class="px-3 py-2.5 text-right font-medium text-orange-600"
										>{fmtSigned(p.ajustes)}</td
									>
									{#if conTraslados}
										<td class="px-3 py-2.5 text-right font-medium text-purple-600"
											>{fmtSigned(p.traslados)}</td
										>
									{/if}
									<td
										class="border-l border-light-four px-3 py-2.5 text-right font-black {p.stock_final <
										0
											? 'text-red-600'
											: p.bajo_minimo
												? 'text-orange-600'
												: 'text-light-black'}"
										title={p.bajo_minimo ? `Stock mínimo: ${p.stock_minimo}` : ''}
									>
										{fmtQty(p.stock_final)}
									</td>
									<td class="px-3 py-2.5 text-right text-light-black/70">
										{p.importe_vendido ? formatCurrency(p.importe_vendido) : '-'}
									</td>
									<td class="px-3 py-2.5 text-right text-light-black/70"
										>{formatCurrency(p.valor_final)}</td
									>
								</tr>
							{/each}
						{:else}
							<tr>
								<td colspan={conTraslados ? 11 : 10} class="py-12 text-center text-light-black/40">
									No hay productos para mostrar con los filtros seleccionados.
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{:else}
		<div
			class="flex h-96 flex-col items-center justify-center gap-4 rounded-3xl border border-light-four bg-light-one"
		>
			<div
				class="h-12 w-12 animate-spin rounded-full border-4 border-red-200 border-t-red-600"
			></div>
			<p class="animate-pulse text-xs font-bold tracking-widest text-light-black/40 uppercase">
				Calculando arqueo semanal...
			</p>
		</div>
	{/if}
</div>
