#!/usr/bin/env python3
"""Conciliación bancaria mensual de DHS Videoporteros (Banco Sabadell).

Uso:  python3 -I conciliar.py CARPETA_ENTRADA MES(AAAA-MM) SALIDA.xlsx

En CARPETA_ENTRADA van los archivos que Joel sube desde la app (carpeta de Drive «DHS Banco/AAAA-MM»):
  EXTRACTO__*   extracto de la cuenta en Norma 43 (texto). Si es Excel/PDF, este script no lo lee: hay que pasarlo a mano.
  REMESAS__*    ficheros SEPA de adeudos (Cuaderno 19-14, texto de 600 posiciones), sueltos o dentro de ZIP/RAR.
  FACTURAS__*.json  foto de las facturas de Contasimple que guarda el puente al subir los archivos.

Saca un Excel con: Resumen, Remesas (cuadre con el banco), Recibos (cruzados con su factura), Devoluciones,
Otros ingresos, Pendientes de cobro, Avisos y Movimientos. Todo lo raro va a «Avisos».
Solo lee: no toca el banco, ni Contasimple, ni la app.
"""
import sys, os, re, json, glob, zipfile, subprocess, tempfile, datetime as dt, collections

def dec(b):
    try: return b.decode('utf-8')
    except UnicodeDecodeError: return b.decode('latin-1')

def f(l, a, b): return l[a-1:b].strip()
def D8(s): return dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))
def D6(s): return dt.date(2000 + int(s[:2]), int(s[2:4]), int(s[4:6]))
def limpio(s): return s.replace('�', 'Ñ')

# ---------------------------------------------------------------- archivos
def desempaquetar(ruta, destino):
    """Devuelve la lista de ficheros de texto que hay dentro (o el propio fichero)."""
    low = ruta.lower()
    if low.endswith('.zip'):
        with zipfile.ZipFile(ruta) as z:
            z.extractall(destino)
        return [p for p in glob.glob(destino + '/**/*', recursive=True) if os.path.isfile(p)]
    if low.endswith('.rar'):
        for cmd in (['unar', '-q', '-o', destino, ruta], ['7z', 'x', '-y', '-o' + destino, ruta], ['unrar', 'x', '-o+', ruta, destino + '/']):
            try:
                subprocess.run(cmd, check=True, capture_output=True); break
            except Exception: pass
        else:
            js = ("const {createExtractorFromFile}=require(process.env.UNRAR_JS||'node-unrar-js');"
                  "(async()=>{const e=await createExtractorFromFile({filepath:process.argv[1],targetPath:process.argv[2]});[...e.extract().files];})();")
            subprocess.run(['node', '-e', js, ruta, destino], check=True, capture_output=True)
        return [p for p in glob.glob(destino + '/**/*', recursive=True) if os.path.isfile(p)]
    return [ruta]

# ---------------------------------------------------------------- SEPA 19-14
def leer_n19(texto, nombre):
    L = [l for l in texto.splitlines() if l.strip()]
    if not L or not L[0].startswith('0119143'): return None
    rem = {'fichero': nombre, 'ref': re.sub(r'\D', '', nombre)[-10:] or nombre, 'enviada': None, 'grupos': [], 'total': 0, 'n': 0}
    recs = []; fecha = None
    for l in L:
        t = l[:2]
        if t == '01': rem['enviada'] = D8(f(l, 116, 123)) if re.match(r'\d{8}', f(l, 116, 123)) else None
        elif t == '02': fecha = D8(f(l, 46, 53))
        elif t == '03':
            ref = f(l, 11, 45)
            recs.append({'remesa': rem['ref'], 'cobro': fecha, 'ref': ref, 'factura_escrita': ref[:-10] if len(ref) > 10 and ref[-10:].isdigit() else ref,
                         'mandato': limpio(f(l, 46, 80)), 'tipo': f(l, 81, 84), 'importe': int(f(l, 89, 99)) / 100,
                         'deudor': limpio(f(l, 119, 188)), 'cuenta4': f(l, 404, 437)[-4:], 'concepto': limpio(f(l, 442, 581))})
        elif t == '04': rem['grupos'].append({'cobro': D8(f(l, 38, 45)), 'total': int(f(l, 46, 62)) / 100, 'n': int(f(l, 63, 70))})
        elif t == '99': rem['total'] = int(f(l, 3, 19)) / 100; rem['n'] = int(f(l, 20, 27))
    return rem, recs

# ---------------------------------------------------------------- Norma 43
COMUNES = {'01': 'Talones/reintegros', '02': 'Abonarés/ingresos', '03': 'Recibos domiciliados', '04': 'Transferencias',
           '05': 'Amortización préstamos', '06': 'Remesas de efectos', '07': 'Suscripciones', '08': 'Dividendos', '09': 'Bolsa',
           '10': 'Gasolina', '11': 'Cajeros', '12': 'Tarjetas', '13': 'Extranjero', '14': 'Devoluciones e impagados',
           '15': 'Nóminas/Seg. Social', '16': 'Timbres', '17': 'Intereses/comisiones', '18': 'Cheques', '99': 'Varios'}
def leer_n43(texto):
    movs = []; cuenta = None
    for l in texto.splitlines():
        if len(l) < 2: continue
        t = l[:2]
        if t == '11': cuenta = f(l, 3, 20)[-4:]
        elif t == '22':
            imp = int(f(l, 29, 42)) / 100 * (-1 if f(l, 28, 28) == '1' else 1)
            movs.append({'fecha': D6(f(l, 11, 16)), 'valor': D6(f(l, 17, 22)), 'comun': f(l, 23, 24), 'propio': f(l, 25, 27),
                         'importe': imp, 'doc': f(l, 43, 52), 'ref1': f(l, 53, 64), 'ref2': f(l, 65, 80), 'texto': '', 'cuenta4': cuenta})
        elif t == '23' and movs:
            movs[-1]['texto'] = (movs[-1]['texto'] + ' ' + limpio(f(l, 5, 42)) + ' ' + limpio(f(l, 43, 80))).strip()
    for m in movs:
        m['tipo'] = COMUNES.get(m['comun'], m['comun'])
        m['texto'] = re.sub(r'\s+', ' ', (m['texto'] + ' ' + m['ref2']).strip())
    return movs

# ---------------------------------------------------------------- números de factura
def clave_factura(s):
    """'2026-0197', '26-0197', 'F26-0197', '260197' → ('26', 197). Devuelve None si no se reconoce."""
    s = re.sub(r'^[A-Za-z]+', '', str(s or '').strip())
    m = re.match(r'^(20)?(\d{2})[-/ ]?0*(\d{1,4})$', s)
    if m: return (m.group(2), int(m.group(3)))
    return None

def cruzar(recs, facturas):
    porClave = collections.defaultdict(list)
    for F in facturas:
        k = clave_factura(F.get('numero'))
        if k: porClave[k].append(F)
    for r in recs:
        k = clave_factura(r['factura_escrita'])
        cand = porClave.get(k, []) if k else []
        ok = [F for F in cand if abs((F.get('total') or 0) - r['importe']) < 0.01]
        if ok: r['factura'] = ok[0]; r['cruce'] = 'OK'
        elif cand: r['factura'] = cand[0]; r['cruce'] = f"Importe distinto: factura {cand[0].get('total')} €"
        else:
            mism = [F for F in facturas if abs((F.get('total') or 0) - r['importe']) < 0.01]
            nom = re.sub(r'[^A-Z0-9]', '', r['deudor'].upper().replace('CDAD', '').replace('PROP', ''))[:10]
            fino = [F for F in mism if nom[:6] and nom[:6] in re.sub(r'[^A-Z0-9]', '', str(F.get('cliente', '')).upper())]
            if len(fino) == 1: r['factura'] = fino[0]; r['cruce'] = 'Por importe y comunidad (la referencia del recibo está mal)'
            elif len(mism) == 1: r['factura'] = mism[0]; r['cruce'] = 'Probable, solo por importe: COMPROBAR'
            else: r['factura'] = None; r['cruce'] = 'SIN FACTURA ENCONTRADA'

# ---------------------------------------------------------------- principal
def main(entrada, mes, salida):
    y, mo = map(int, mes.split('-')); ini = dt.date(y, mo, 1); fin = (dt.date(y + (mo == 12), mo % 12 + 1, 1) - dt.timedelta(days=1))
    tmp = tempfile.mkdtemp()
    rems, recs, movs, facturas, avisos, noleidos = [], [], [], [], [], []
    for p in sorted(glob.glob(os.path.join(entrada, '*'))):
        n = os.path.basename(p)
        if n.startswith('FACTURAS__') and n.endswith('.json'):
            facturas = json.load(open(p, encoding='utf-8')); continue
        tipo = 'extracto' if n.startswith('EXTRACTO__') else 'remesas' if n.startswith('REMESAS__') else None
        if not tipo: continue
        for q in desempaquetar(p, tempfile.mkdtemp(dir=tmp)):
            txt = dec(open(q, 'rb').read())
            r = leer_n19(txt, os.path.basename(q))
            if r: rems.append(r[0]); recs += r[1]; continue
            if txt[:2] == '11' and '\n22' in txt: movs += leer_n43(txt); continue
            noleidos.append(os.path.basename(q))
    for x in noleidos: avisos.append(('Archivo', x, '', 'No es Norma 43 ni SEPA: no se ha podido leer, revisarlo a mano'))
    if not movs: avisos.append(('Extracto', '', '', 'NO hay extracto en Norma 43: sin él no se pueden ver abonos ni devoluciones'))
    if not facturas: avisos.append(('Facturas', '', '', 'NO hay foto de facturas de Contasimple: no se puede cruzar recibo ↔ factura'))
    # 1) cada remesa cuadra por dentro
    for r in rems:
        s = round(sum(x['importe'] for x in recs if x['remesa'] == r['ref']), 2)
        if abs(s - r['total']) > 0.005: avisos.append(('Remesa', r['ref'], s, f"La suma de recibos ({s}) no es el total del fichero ({r['total']})"))
    # 2) cada fecha de cobro tiene su abono en el banco
    usados = set(); grupos = []
    for r in rems:
        for g in r['grupos']:
            c = [i for i, m in enumerate(movs) if i not in usados and m['importe'] > 0 and abs(m['importe'] - g['total']) < 0.005 and -3 <= (m['fecha'] - g['cobro']).days <= 7]
            if c: usados.add(c[0])
            grupos.append({**g, 'remesa': r['ref'], 'enviada': r['enviada'], 'abono': movs[c[0]] if c else None})
            if movs and not c and g['cobro'] <= fin:
                avisos.append(('Remesa', r['ref'], g['total'], f"No aparece el abono de la remesa del {g['cobro']:%d/%m} en el extracto"))
    # 3) devoluciones: cargos de concepto 14 o con «DEVOL» en el texto
    devs = []
    for i, m in enumerate(movs):
        if m['importe'] < 0 and (m['comun'] == '14' or re.search(r'DEVOL|IMPAGAD|RECHAZ', m['texto'], re.I)):
            usados.add(i)
            c = [x for x in recs if abs(x['importe'] + m['importe']) < 0.005]
            nm = [x for x in c if any(w in m['texto'].upper() for w in x['deudor'].upper().split() if len(w) > 3)]
            x = (nm or c or [None])[0]
            devs.append({'mov': m, 'recibo': x})
            if x: x['devuelto'] = m['fecha']
            avisos.append(('Devolución', x['deudor'] if x else m['texto'], -m['importe'], f"Recibo DEVUELTO el {m['fecha']:%d/%m}: hay que reclamarlo" + ('' if x else ' (no se sabe de qué recibo; mirar el texto)')))
    # 4) recibos ↔ facturas
    if facturas: cruzar(recs, facturas)
    for x in recs:
        if facturas and x.get('cruce') != 'OK': avisos.append(('Recibo', x['deudor'], x['importe'], f"{x['cruce']} (ref. escrita «{x['factura_escrita']}», cobro {x['cobro']:%d/%m})"))
    # 5) dobles: misma factura en dos recibos, o misma comunidad e importe en el mes
    k = collections.defaultdict(list); vistos = set()
    for x in recs:
        if x.get('factura'): k[('f', x['factura'].get('numero'))].append(x)
        k[('c', x['deudor'], x['importe'])].append(x)
    for kk, L in k.items():
        grupo = frozenset(id(x) for x in L)
        if len(grupo) > 1 and grupo not in vistos and not all(x.get('devuelto') for x in L[:-1]):
            vistos.add(grupo)
            avisos.append(('Doble', L[0]['deudor'], L[0]['importe'], ('Misma factura ' + str(kk[1]) if kk[0] == 'f' else 'Mismo importe y comunidad') + ' cobrada ' + str(len(L)) + ' veces: ' + ', '.join(f"{x['cobro']:%d/%m}" for x in L)))
    # 6) otros ingresos (transferencias, TPV…) → factura por importe
    otros = []
    for i, m in enumerate(movs):
        if i in usados or m['importe'] <= 0: continue
        c = [F for F in facturas if abs((F.get('total') or 0) - m['importe']) < 0.01]
        otros.append({'mov': m, 'factura': c[0] if len(c) == 1 else None, 'nota': 'Una factura con ese importe' if len(c) == 1 else (f'{len(c)} facturas con ese importe' if c else 'Sin factura con ese importe')})
    # 7) pendientes de cobro (según Contasimple + app de cobros)
    pend = sorted([F for F in facturas if (F.get('pendiente') or 0) > 0.01 and not F.get('rectificativa')], key=lambda F: F.get('fecha') or '')
    escribir(salida, mes, ini, fin, rems, grupos, recs, devs, otros, pend, avisos, movs, facturas)
    print(json.dumps({'remesas': len(rems), 'recibos': len(recs), 'total_recibos': round(sum(x['importe'] for x in recs), 2),
                      'movimientos': len(movs), 'devoluciones': len(devs), 'pendientes': len(pend),
                      'importe_pendiente': round(sum(F['pendiente'] for F in pend), 2), 'avisos': len(avisos)}, ensure_ascii=False))

# ---------------------------------------------------------------- Excel
def escribir(salida, mes, ini, fin, rems, grupos, recs, devs, otros, pend, avisos, movs, facturas):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter as L
    EUR = '#,##0.00 €;-#,##0.00 €'; FEC = 'dd/mm/yyyy'
    H = Font(bold=True, color='FFFFFF'); HF = PatternFill('solid', fgColor='1E2A45'); AM = PatternFill('solid', fgColor='FFF4CC')
    wb = Workbook()
    def hoja(nombre, cab, filas, anchos, eur=(), fec=()):
        ws = wb.create_sheet(nombre); ws.append(cab)
        for c in ws[1]: c.font = H; c.fill = HF; c.alignment = Alignment(wrap_text=True, vertical='center')
        for r in filas: ws.append(r)
        n = ws.max_row
        for i, w in enumerate(anchos, 1): ws.column_dimensions[L(i)].width = w
        for row in ws.iter_rows(min_row=2, max_row=n):
            for j in eur: row[j].number_format = EUR
            for j in fec: row[j].number_format = FEC
        if eur and n > 1:
            ws.append(['TOTAL'] + [''] * (max(eur)))
            for j in eur: ws.cell(n + 1, j + 1, f'=SUM({L(j+1)}2:{L(j+1)}{n})').number_format = EUR
            for c in ws[n + 1]: c.font = Font(bold=True)
        ws.freeze_panes = 'A2'; return ws
    fn = lambda F: (F or {}).get('numero', '')
    hoja('Avisos', ['Tipo', 'Quién / qué', 'Importe', 'Qué pasa'], [list(a) for a in avisos], [12, 40, 13, 100], eur=(2,))
    hoja('Remesas', ['Fecha cobro', 'Remesa', 'Enviada', 'Nº recibos', 'Total remesa', 'Abonado en banco', 'Fecha abono', 'Cuadra'],
         [[g['cobro'], g['remesa'], g['enviada'], g['n'], g['total'], g['abono']['importe'] if g['abono'] else None, g['abono']['fecha'] if g['abono'] else None,
           '✔' if g['abono'] else ('sin extracto' if not movs else '✖ NO ESTÁ EN EL BANCO')] for g in sorted(grupos, key=lambda g: g['cobro'])],
         [12, 14, 12, 10, 14, 15, 12, 22], eur=(4, 5), fec=(0, 2, 6))
    hoja('Recibos', ['Fecha cobro', 'Remesa', 'Comunidad', 'Ref. escrita', 'Factura', 'Fecha factura', 'Total factura', 'Importe recibo', 'Cruce', 'Devuelto'],
         [[x['cobro'], x['remesa'], x['deudor'], x['factura_escrita'], fn(x.get('factura')), (x.get('factura') or {}).get('fecha', ''), (x.get('factura') or {}).get('total'),
           x['importe'], x.get('cruce', 'sin facturas'), x.get('devuelto')] for x in sorted(recs, key=lambda x: (x['cobro'], x['deudor']))],
         [12, 13, 38, 16, 13, 12, 13, 13, 50, 12], eur=(6, 7), fec=(0, 9))
    hoja('Devoluciones', ['Fecha', 'Importe', 'Texto del banco', 'Recibo', 'Remesa del', 'Factura'],
         [[d['mov']['fecha'], -d['mov']['importe'], d['mov']['texto'], (d['recibo'] or {}).get('deudor', '¿?'), (d['recibo'] or {}).get('cobro'), fn((d['recibo'] or {}).get('factura'))] for d in devs],
         [12, 13, 60, 38, 12, 13], eur=(1,), fec=(0, 4))
    hoja('Otros ingresos', ['Fecha', 'Importe', 'Tipo', 'Texto del banco', 'Factura', 'Cliente factura', 'Nota'],
         [[o['mov']['fecha'], o['mov']['importe'], o['mov']['tipo'], o['mov']['texto'], fn(o['factura']), (o['factura'] or {}).get('cliente', ''), o['nota']] for o in otros],
         [12, 13, 20, 60, 13, 34, 30], eur=(1,), fec=(0,))
    hoy = dt.date.today()
    hoja('Pendientes de cobro', ['Factura', 'Fecha', 'Cliente', 'Total', 'Pendiente', 'Días', 'Origen del dato'],
         [[F.get('numero'), F.get('fecha'), F.get('cliente'), F.get('total'), F.get('pendiente'),
           (hoy - dt.date.fromisoformat(F['fecha'])).days if F.get('fecha') else None, F.get('fuenteCobro', '')] for F in pend],
         [13, 12, 40, 13, 13, 8, 16], eur=(3, 4))
    hoja('Movimientos', ['Fecha', 'Valor', 'Tipo', 'Importe', 'Texto', 'Documento'],
         [[m['fecha'], m['valor'], m['tipo'], m['importe'], m['texto'], m['doc']] for m in movs], [12, 12, 22, 13, 70, 12], eur=(3,), fec=(0, 1))
    ws = wb['Sheet']; ws.title = 'Resumen'; wb.move_sheet(ws, -(len(wb.sheetnames) - 1))
    ws['A1'] = f'Conciliación bancaria DHS · {mes}'; ws['A1'].font = Font(bold=True, size=14, color='1E2A45')
    filas = [('Periodo', f'{ini:%d/%m/%Y} – {fin:%d/%m/%Y}'),
             ('Remesas (fechas de cobro)', len(grupos)), ('Recibos en remesas', len(recs)), ('Total recibos', "=SUM(Recibos!H2:H%d)" % (len(recs) + 1)),
             ('Recibos devueltos', len(devs)), ('Importe devuelto', "=SUM(Devoluciones!B2:B%d)" % (len(devs) + 1)),
             ('Ingresos fuera de remesas', len(otros)), ('Movimientos del extracto', len(movs)),
             ('Facturas pendientes de cobro', len(pend)), ('Importe pendiente', "=SUM('Pendientes de cobro'!E2:E%d)" % (len(pend) + 1)),
             ('AVISOS A REVISAR', len(avisos))]
    for i, (a, b) in enumerate(filas, 3):
        ws.cell(i, 1, a).font = Font(bold=True); c = ws.cell(i, 2, b)
        if 'mporte' in a or 'Total' in a: c.number_format = EUR
    ws.cell(len(filas) + 2, 2).fill = AM
    ws.cell(len(filas) + 4, 1, 'Los avisos están en la pestaña «Avisos». Lo que no cuadra no se da por bueno: se revisa a mano.').font = Font(italic=True, color='9A3412')
    ws.column_dimensions['A'].width = 32; ws.column_dimensions['B'].width = 26
    wb.save(salida)

if __name__ == '__main__':
    if len(sys.argv) != 4: sys.exit(__doc__)
    main(*sys.argv[1:])
