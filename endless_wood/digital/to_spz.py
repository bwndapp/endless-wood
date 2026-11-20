# A 3DGS .ply (SH degree 0) -> .spz (Niantic's compact splat format, version 2): gzip of
#   header: magic 'NGSP' (0x5053474e), version 2, point count, SH degree, fractional bits, flags, reserved
#   positions: 24-bit fixed point per coordinate; alphas: sigmoid(opacity) as a byte; colours: SH DC * 0.15 + 0.5 as bytes;
#   scales: (log scale + 10) * 16 as bytes; rotations: x, y, z of the unit quaternion with w >= 0, as (v + 1) * 127.5
# Coordinates are written as they are in the .ply (no change of frame).
# Run: python to_spz.py in.ply out.spz
import sys, gzip, struct
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
with open(src, 'rb') as f:
    head = b''
    while not head.endswith(b'end_header\n'): head += f.readline()
    lines = head.decode().split('\n')
    n = int(next(l for l in lines if l.startswith('element vertex')).split()[2])
    names = [l.split()[2] for l in lines if l.startswith('property float')]
    a = np.frombuffer(f.read(n * 4 * len(names)), np.float32).reshape(n, len(names))
col = {k: a[:, i] for i, k in enumerate(names)}

FB = 12   # fractional bits: 1/4096 m steps, and room for +-2048 m
pos = np.stack([col['x'], col['y'], col['z']], 1)
fx = np.clip(np.round(pos * (1 << FB)), -(1 << 23), (1 << 23) - 1).astype(np.int32)
p24 = np.stack([fx & 0xff, (fx >> 8) & 0xff, (fx >> 16) & 0xff], 2).astype(np.uint8).reshape(-1)
u8 = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8)
alpha = u8(255 / (1 + np.exp(-col['opacity'])))
colors = u8(np.stack([col['f_dc_0'], col['f_dc_1'], col['f_dc_2']], 1) * (0.15 * 255) + 127.5).reshape(-1)
scales = u8((np.stack([col['scale_0'], col['scale_1'], col['scale_2']], 1) + 10) * 16).reshape(-1)
q = np.stack([col['rot_0'], col['rot_1'], col['rot_2'], col['rot_3']], 1)   # (w, x, y, z)
q /= np.linalg.norm(q, axis=1, keepdims=True)
q *= np.where(q[:, :1] < 0, -1, 1)
rot = u8(q[:, 1:] * 127.5 + 127.5).reshape(-1)
body = struct.pack('<IIIBBBB', 0x5053474e, 2, n, 0, FB, 0, 0) + p24.tobytes() + alpha.tobytes() + colors.tobytes() + scales.tobytes() + rot.tobytes()
with open(dst, 'wb') as f: f.write(gzip.compress(body, 9))
print(f'{n} splats: {len(body) / n:.1f} bytes each before gzip; {src} -> {dst}')
