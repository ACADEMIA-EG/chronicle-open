"""A minimal reader for the binary table in a FITS file (enough for Kepler/TESS light curves), using numpy only: no astropy needed."""
import numpy as np
def read_bintable(data: bytes, ext_name: str = 'LIGHTCURVE'):
    """Minimal FITS reader: returns (header dict of the table extension, {column: numpy array}) for the named BINTABLE."""
    pos = 0
    while pos < len(data):
        header = {}
        while True:
            block = data[pos:pos + 2880]; pos += 2880
            if len(block) < 2880: return None, None
            end = False
            for i in range(0, 2880, 80):
                card = block[i:i + 80].decode('ascii', 'replace')
                key = card[:8].strip()
                if key == 'END': end = True; break
                if card[8:10] == '= ':
                    val = card[10:].split('/')[0].strip().strip("'").strip()
                    header[key] = val
            if end: break
        nax = int(header.get('NAXIS', 0)); size = 0
        if nax:
            size = abs(int(header.get('BITPIX', 8))) // 8
            for k in range(1, nax + 1): size *= int(header.get(f'NAXIS{k}', 0))
        size += int(header.get('PCOUNT', 0)) * 0
        nbytes = ((size + 2879) // 2880) * 2880
        if header.get('XTENSION') == 'BINTABLE' and header.get('EXTNAME', '') == ext_name:
            rowlen, nrows, nf = int(header['NAXIS1']), int(header['NAXIS2']), int(header['TFIELDS'])
            fmt = {'D': '>f8', 'E': '>f4', 'J': '>i4', 'I': '>i2', 'K': '>i8', 'L': 'u1', 'B': 'u1'}
            fields, off = [], 0
            for i in range(1, nf + 1):
                form = header[f'TFORM{i}']; m = ''.join(ch for ch in form if ch.isdigit()); rep = int(m) if m else 1; code = form[len(m)]
                fields.append((header[f'TTYPE{i}'], off, fmt[code], rep)); off += rep * np.dtype(fmt[code]).itemsize
            raw = np.frombuffer(data[pos:pos + rowlen * nrows], dtype='u1').reshape(nrows, rowlen)
            cols = {}
            for name, o, dt, rep in fields:
                if rep == 1: cols[name] = raw[:, o:o + np.dtype(dt).itemsize].copy().view(dt).reshape(nrows).astype(dt.replace('>', '<') if dt.startswith('>') else dt)
            return header, cols
        pos += nbytes
    return None, None
