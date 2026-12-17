import assert from 'node:assert/strict';
import { nativeNavigationOrigin as origin } from './cms-native-navigation-transport.mts';

type UploadResponse = {
  url(): string;
  status(): number;
  json(): Promise<unknown>;
};
type UploadLocator = {
  fill(value: string): Promise<void>;
  setInputFiles(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
  click(): Promise<void>;
  filter(options: { hasText: string }): UploadLocator;
  waitFor(): Promise<void>;
  innerText(): Promise<string>;
  inputValue(): Promise<string>;
  count(): Promise<number>;
};
type UploadPage = {
  getByLabel(label: string): UploadLocator;
  getByRole(role: 'button', options: { name: string }): UploadLocator;
  locator(selector: string): UploadLocator;
  waitForResponse(predicate: (result: UploadResponse) => boolean): Promise<UploadResponse>;
};

type UploadedImage = { id: number; sha256: string };

export async function verifyNativePrivateUpload(
  page: UploadPage,
  useCookie: (cookie: null) => Promise<void>,
  imageBytes: Buffer,
): Promise<UploadedImage> {
  const uploadPath = origin + '/api/ntc/admin/media/upload';
  const uploadTitle = page.getByLabel('Título da imagem privada');
  const uploadAlt = page.getByLabel('Texto alternativo da imagem privada');
  const uploadFile = page.getByLabel('Arquivo de imagem privada');
  const uploadButton = page.getByRole('button', { name: 'Enviar para armazenamento privado' });
  const uploadStatus = page.locator('[data-ntc-media-upload-status]');
  const receipt = page.locator('[data-ntc-media-receipt]');
  async function fillUpload(): Promise<void> {
    await uploadTitle.fill('Imagem privada do navegador');
    await uploadAlt.fill('Alternativa sintética');
    await uploadFile.setInputFiles({
      name: 'synthetic.png',
      mimeType: 'image/png',
      buffer: imageBytes,
    });
  }
  await fillUpload();
  const uploadResponse = page.waitForResponse((result) => result.url() === uploadPath);
  await uploadButton.click();
  const uploaded = await uploadResponse;
  assert.equal(uploaded.status(), 201);
  const savedImage = await uploaded.json();
  assert.ok(typeof savedImage === 'object' && savedImage !== null && !Array.isArray(savedImage));
  assert.ok('status' in savedImage && savedImage.status === 'published');
  assert.ok('rights' in savedImage && savedImage.rights === 'authorized');
  assert.ok('id' in savedImage && typeof savedImage.id === 'number');
  assert.ok(Number.isSafeInteger(savedImage.id) && savedImage.id > 0);
  assert.ok('sha256' in savedImage && typeof savedImage.sha256 === 'string');
  assert.match(savedImage.sha256, /^[a-f0-9]{64}$/);
  await uploadStatus.filter({ hasText: 'Imagem privada armazenada.' }).waitFor();
  assert.match(await receipt.innerText(), /disponível para utilização editorial/);
  assert.equal(await uploadFile.inputValue(), '');
  assert.equal(await uploadTitle.inputValue(), '');
  await useCookie(null);
  await fillUpload();
  const deniedUpload = page.waitForResponse((result) => result.url() === uploadPath);
  await uploadButton.click();
  assert.equal((await deniedUpload).status(), 401);
  await uploadStatus.filter({ hasText: 'Envio não confirmado.' }).waitFor();
  assert.equal(await receipt.count(), 0);
  assert.equal(await uploadFile.inputValue(), '');
  return { id: savedImage.id, sha256: savedImage.sha256 };
}
