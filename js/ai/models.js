// The networks this app can download. Every file is pinned to one commit and checked against its sha256.
const hf = (repo, commit, path, size, sha256) => ({ url: `https://huggingface.co/${repo}/resolve/${commit}/${path}`, name: path.split('/').pop(), size, sha256 });

export const MODELS = {
  subject: {
    name: 'BiRefNet lite (8-bit weights)', purpose: 'Select subject', licence: 'MIT',
    source: 'https://huggingface.co/pablitoooo/birefnet-lite-onnx-int8', original: 'https://huggingface.co/ZhengPeng7/BiRefNet_lite',
    files: [hf('pablitoooo/birefnet-lite-onnx-int8', '64de76475c20bb5b656481b50e91dd7814f2d7f6', 'bilite-dc-w8.onnx', 47428513, '0e09ca2fa4af5e2332f6b0140a6de4a6deb0c64414cfc6709fc6a98bb3c4d9f1')],
    sessions: { net: { file: 0, options: { freeDimensionOverrides: { h: 512, w: 512 } } } }, // fixed size: loads in 4 s instead of 20 s
  },
  sky: {
    name: 'PP-MobileSeg base', purpose: 'Select sky', licence: 'Apache-2.0',
    source: 'https://huggingface.co/srom5/pp-mobileseg-base-ade20k-onnx', original: 'https://github.com/PaddlePaddle/PaddleSeg',
    files: [hf('srom5/pp-mobileseg-base-ade20k-onnx', '3d2263fef56e6e9ad46292c76df5bde354ff9261', 'pp-mobileseg-base.onnx', 24139151, '7ce5e6dd5ca4496bab5b995dc14b6c5218d48f75c0abbb5c90093473614c033f')],
    sessions: { net: { file: 0 } },
  },
  depth: {
    name: 'Depth Anything V2 Small (4-bit weights)', purpose: 'Depth map', licence: 'Apache-2.0',
    source: 'https://huggingface.co/onnx-community/depth-anything-v2-small', original: 'https://huggingface.co/depth-anything/Depth-Anything-V2-Small',
    files: [hf('onnx-community/depth-anything-v2-small', '4472b7362082ad9968fee890ca0f1e5aca36b93d', 'onnx/model_q4.onnx', 27404416, '5d55b02762e1907589158af3e366bd61ddf648155852a07bbf5e3a074639fcf8')],
    sessions: { net: { file: 0 } },
  },
  object: {
    name: 'SlimSAM-77 (box and tap version)', purpose: 'Select object', licence: 'Apache-2.0',
    source: 'https://huggingface.co/ArAnirudh/slimsam-77-uniform-boxes', original: 'https://huggingface.co/Zigeng/SlimSAM-uniform-77',
    files: [
      hf('ArAnirudh/slimsam-77-uniform-boxes', '6a74f508b2cb129eda9f9519d67574f1ec27429f', 'onnx/vision_encoder.onnx', 23276014, '9f8433273a6750b587779baa0cf5508111001bf7e7acfcf585d370139fd366d0'),
      hf('ArAnirudh/slimsam-77-uniform-boxes', '6a74f508b2cb129eda9f9519d67574f1ec27429f', 'onnx/prompt_encoder_mask_decoder.onnx', 16488736, '0f2d40e6e750fe26aebcf9760b6fdf402fecf4fabf3f724613135a8f270f5d10'),
    ],
    // Fixed batch size is needed, not only faster: without it onnxruntime-web 1.31.1 computes wrong indices on the GPU and the masks are bad.
    // The decoder is quick on the CPU; its 8-bit version left holes in objects.
    sessions: { encoder: { file: 0, options: { freeDimensionOverrides: { batch_size: 1 } } }, decoder: { file: 1, cpu: true } },
  },
};

export const modelInfo = Object.entries(MODELS).map(([id, m]) => ({
  id, name: m.name, purpose: m.purpose, licence: m.licence, source: m.source, original: m.original,
  size: m.files.reduce((s, f) => s + f.size, 0),
  files: m.files.map(({ url, size, sha256 }) => ({ url, size, sha256 })),
}));
