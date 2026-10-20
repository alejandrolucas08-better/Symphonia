import { test, expect } from "@playwright/test";
import {
  defaultUser,
  mockAuthenticated,
  mockCallApi,
  mockLogin,
  mockRegister,
  mockVerifyEmail,
  token,
} from "./helpers";

const protectedRoutes = ["/home", "/call/demo-room/setup", "/call/demo-room"];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/providers", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ google: false }) }),
  );
});

test("cadastro: confirma o e-mail antes de entrar", async ({ page }) => {
  await mockRegister(page, {
    user: { ...defaultUser, name: "Bruno Lima", email: "bruno@example.com" },
  });
  await page.goto("/register");
  await page.getByLabel("nome", { exact: true }).fill("Bruno Lima");
  await page.getByLabel("email", { exact: true }).fill("bruno@example.com");
  await page.getByLabel("senha", { exact: true }).fill("secret-123");
  await page.getByLabel("confirmar senha").fill("secret-123");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("heading", { name: "Confira seu e-mail" })).toBeVisible();
  await mockVerifyEmail(page, { ...defaultUser, name: "Bruno Lima", email: "bruno@example.com" });
  await page.goto("/verify-email?token=valid-test-token");
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "BRUNO LIMA.",
  );
  await expect(page.locator(".account-name")).toHaveText("Bruno Lima");
});

test("cadastro: email duplicado é rejeitado", async ({ page }) => {
  await mockRegister(page, {
    status: 409,
    error: "email already registered",
  });
  await page.goto("/register");
  await page.getByLabel("nome", { exact: true }).fill("Bruno Lima");
  await page.getByLabel("email", { exact: true }).fill("bruno@example.com");
  await page.getByLabel("senha", { exact: true }).fill("secret-123");
  await page.getByLabel("confirmar senha").fill("secret-123");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Este email já está cadastrado.",
  );
  await expect(page).toHaveURL(/\/register$/);
});

test("login: credenciais válidas entram em /home", async ({ page }) => {
  await mockLogin(page);
  await page.goto("/login");
  await page.getByLabel("email", { exact: true }).fill("ana@example.com");
  await page.getByLabel("senha", { exact: true }).fill("secret-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "ANA SOUZA.",
  );
  await expect(page.locator(".account-name")).toHaveText("Ana Souza");
});

test("convite retorna à configuração da sala depois do login", async ({ page }) => {
  await mockLogin(page);
  await mockCallApi(page);
  await page.goto("/call/equipe-42/setup");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("email", { exact: true }).fill("ana@example.com");
  await page.getByLabel("senha", { exact: true }).fill("secret-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/call\/equipe-42\/setup$/);
});

test("login: credenciais inválidas exibem erro", async ({ page }) => {
  await mockLogin(page, { status: 401, error: "invalid email or password" });
  await page.goto("/login");
  await page.getByLabel("email", { exact: true }).fill("ana@example.com");
  await page.getByLabel("senha", { exact: true }).fill("senha-errada");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Email ou senha inválidos.");
  await expect(page).toHaveURL(/\/login$/);
});

test("logout: encerra a sessão e volta ao início", async ({ page }) => {
  await mockLogin(page);
  await page.goto("/login");
  await page.getByLabel("email", { exact: true }).fill("ana@example.com");
  await page.getByLabel("senha", { exact: true }).fill("secret-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/home");
  await expect(page).toHaveURL(/\/login$/);
});

test("sessão: token válido restaura autenticação ao recarregar", async ({
  page,
}) => {
  await mockAuthenticated(page);
  await page.goto("/home");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "ANA SOUZA.",
  );
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "ANA SOUZA.",
  );
  await expect(page.locator(".account-name")).toHaveText("Ana Souza");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("symphonia_token")))
    .toBe(token);
  expect(
    await page.evaluate(() => sessionStorage.getItem("symphonia_token")),
  ).toBeNull();
});

test("sessão: token inválido redireciona para login", async ({ page }) => {
  await page.addInitScript((tkn) => {
    localStorage.setItem("symphonia_token", tkn);
  }, token);
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "invalid or expired token" }),
    }),
  );
  await page.goto("/home");
  await expect(page).toHaveURL(/\/login$/);
});

test("rotas privadas exigem autenticação", async ({ page }) => {
  for (const route of protectedRoutes) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login$/);
  }
  await expect(page.getByLabel("email", { exact: true })).toBeVisible();
});

test("recuperação solicita link sem revelar existência da conta e redefine a senha", async ({ page }) => {
  await page.route("**/api/auth/forgot-password", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "sent" }) }));
  await page.route("**/api/auth/reset-password", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "password changed" }) }));
  await page.goto("/forgot-password");
  await page.getByLabel("e-mail").fill("ana@example.com");
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByRole("status")).toContainText("Se este e-mail tiver uma conta");
  await page.goto("/reset-password?token=reset-test-token");
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel("nova senha", { exact: true }).fill("new-secret-123");
  await page.getByLabel("confirmar nova senha").fill("new-secret-123");
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByRole("status")).toContainText("Senha atualizada");
});

test("troca de senha mantém a sessão atual e atualiza o token", async ({ page }) => {
  await mockAuthenticated(page);
  await page.route("**/api/auth/change-password", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { Authorization: "Bearer renewed-token" }, body: JSON.stringify({ message: "password changed" }) }));
  await page.goto("/account/password");
  await page.getByLabel("senha atual").fill("old-secret-123");
  await page.getByLabel("nova senha", { exact: true }).fill("new-secret-123");
  await page.getByLabel("confirmar nova senha").fill("new-secret-123");
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByRole("status")).toHaveText("Senha alterada com sucesso.");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("symphonia_token"))).toBe("renewed-token");
});

test("Google só aparece quando configurado", async ({ page }) => {
  await page.route("**/api/auth/providers", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ google: true }) }));
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Continuar com Google" })).toBeVisible();
});

test("conta existente pode vincular Google com retorno à conta", async ({ page }) => {
  await mockAuthenticated(page);
  await page.route("**/api/auth/providers", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ google: true }) }));
  await page.route("**/api/auth/google/link/start", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: `${new URL(route.request().url()).origin}/auth/google/complete?ticket=linked-test-ticket&return_to=%2Faccount%2Fpassword` }) }));
  await page.route("**/api/auth/google/finish", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { Authorization: "Bearer linked-session" }, body: JSON.stringify({ ...defaultUser, google_linked: true }) }));
  await page.goto("/account/password");
  await page.getByRole("button", { name: "Vincular Google" }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  await expect(page.getByText("Google vinculado")).toBeVisible();
});

test("conta organiza os dados e não mostra a ação de sair de outros dispositivos", async ({ page }) => {
  await mockAuthenticated(page);
  await page.goto("/account/password");
  await expect(page.getByRole("heading", { name: "Dados pessoais" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Acesso à conta" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Excluir conta" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sair de outros dispositivos" })).toHaveCount(0);
});

test("foto só é enviada após enquadrar; cancelar não envia nada", async ({ page }) => {
  await mockAuthenticated(page);
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#da3131";
    ctx.fillRect(0, 0, 300, 300);
    ctx.fillStyle = "#315c72";
    ctx.fillRect(300, 0, 300, 300);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const upload: { count: number; bytes: Buffer } = { count: 0, bytes: Buffer.alloc(0) };
  await page.route("**/api/profile/photo", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(image, "base64") });
    upload.count += 1;
    upload.bytes = route.request().postDataBuffer() ?? Buffer.alloc(0);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...defaultUser, profile_photo_key: "saved.jpg" }) });
  });
  await page.goto("/account/password");
  const input = page.getByLabel("Selecionar foto de perfil");
  const file = { name: "original.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") };
  await input.setInputFiles(file);
  const dialog = page.getByRole("dialog", { name: "Ajustar enquadramento" });
  await expect(dialog).toBeVisible();
  expect(upload.count).toBe(0);
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).not.toBeVisible();
  expect(upload.count).toBe(0);

  await input.setInputFiles(file);
  await dialog.getByLabel("Zoom").fill("1.5");
  const frame = dialog.getByRole("group", { name: /Enquadramento da foto/ });
  await frame.focus();
  await frame.press("ArrowLeft");
  await expect(dialog.locator(".photo-crop-frame img")).toHaveCSS("opacity", "1");
  await dialog.getByRole("button", { name: "Salvar foto" }).click();
  await expect(dialog).not.toBeVisible();
  expect(upload.count).toBe(1);
  expect(upload.bytes.toString("latin1")).toContain("foto-perfil.jpg");
  expect(upload.bytes.toString("latin1")).toContain("image/jpeg");
  const start = upload.bytes.indexOf(Buffer.from([0xff, 0xd8]));
  const end = upload.bytes.indexOf(Buffer.from([0xff, 0xd9]), start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const cropped = upload.bytes.subarray(start, end + 2).toString("base64");
  expect(await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${data}`;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, cropped)).toEqual({ width: 512, height: 512 });
  await expect(page.getByAltText("Sua foto de perfil")).toBeVisible();
  await expect(page.locator(".header-account .avatar img")).toBeVisible();
  await expect(page.locator(".header-account .avatar")).toHaveText("");
});

test("header exibe a foto existente e volta às iniciais ao removê-la", async ({ page }) => {
  await mockAuthenticated(page, { ...defaultUser, profile_photo_key: "antiga.jpg" });
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 20;
    canvas.height = 20;
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.route("**/api/profile/photo", (route) => {
    if (route.request().method() === "GET") {
      expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(image, "base64") });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(defaultUser) });
  });
  await page.goto("/home");
  await expect(page.locator(".header-account .avatar img")).toBeVisible();
  await page.goto("/account/password");
  await expect(page.locator(".header-account .avatar img")).toBeVisible();
  await page.getByRole("button", { name: "Remover foto" }).click();
  await expect(page.locator(".header-account .avatar img")).toHaveCount(0);
  await expect(page.locator(".header-account .avatar")).toHaveText("AS");
});

test("foto maior que 5 MB é rejeitada antes do recorte", async ({ page }) => {
  await mockAuthenticated(page);
  await page.goto("/account/password");
  await page.getByLabel("Selecionar foto de perfil").setInputFiles({
    name: "grande.png", mimeType: "image/png", buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(page.getByRole("alert")).toHaveText("A foto deve ter no máximo 5 MB.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("modal de enquadramento cabe na tela estreita", async ({ page }) => {
  await mockAuthenticated(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/account/password");
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Selecionar foto de perfil").setInputFiles({
    name: "foto.png", mimeType: "image/png", buffer: Buffer.from(image, "base64"),
  });
  const frame = page.locator(".photo-crop-frame");
  await expect(frame).toBeVisible();
  expect(await frame.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= window.innerWidth && bounds.width === 280;
  })).toBe(true);
});
