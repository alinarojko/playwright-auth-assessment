import { test, expect, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

type SeededUser = {
  id: string;
  uuid?: string;
  firstName: string;
  lastName: string;
  username: string;
};

function getSeededUser(): SeededUser {
  const dbPath = path.resolve(process.cwd(), 'data', 'database.json');
  const raw = fs.readFileSync(dbPath, 'utf-8');
  const db = JSON.parse(raw) as { users?: SeededUser[] };

  if (!db.users?.length) {
    throw new Error('No users found in data/database.json');
  }

  const user = db.users.find((item) => item.username);

  if (!user) {
    throw new Error('Could not find a seeded user with a username');
  }

  return user;
}

async function signIn(page: Page, username: string, password: string, remember = false): Promise<void> {
  await page.goto('/signin');

  await page.locator('[data-test="signin-username"] input').fill(username);
  await page.locator('[data-test="signin-password"] input').fill(password);

  const rememberCheckbox = page.locator('input[name="remember"]');
  if (remember && (await rememberCheckbox.count()) > 0) {
    await rememberCheckbox.check();
  }

  await page.locator('[data-test="signin-submit"]').click();
}

async function signOut(page: Page): Promise<void> {
  const signOutButton = page.locator('[data-test="sidenav-signout"]');
  const menuToggle = page.locator('[data-test="sidenav-toggle"]');

  if (!(await signOutButton.isVisible())) {
    if ((await menuToggle.count()) > 0 && await menuToggle.isVisible()) {
      await menuToggle.click();
    }
  }

  await signOutButton.scrollIntoViewIfNeeded();
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();
}

test.describe('User Sign-up and Login', () => {
  test('should redirect unauthenticated user to signin page', async ({ page }) => {
    await page.goto('/personal');
    await expect(page).toHaveURL(/\/signin$/);
  });

  test('should redirect to the home page after login', async ({ page }) => {
    const user = getSeededUser();

    await signIn(page, user.username, 's3cret', true);

    await expect(page).toHaveURL(/\/$/);
  });

  test('should remember a user for 30 days after login', async ({ page, context }) => {
    const user = getSeededUser();

    await signIn(page, user.username, 's3cret', true);
    await expect(page).toHaveURL(/\/$/);

    const cookies = await context.cookies();
    const sessionCookie = cookies.find((cookie) => cookie.name === 'connect.sid');

    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie?.expires).toBeGreaterThan(0);

    await signOut(page);
    await expect(page).toHaveURL(/\/signin$/);
  });

  test('should allow a visitor to sign-up, login, and logout', async ({ page }) => {
    const newUser = {
      firstName: 'Bob',
      lastName: 'Ross',
      username: `PainterJoy${Date.now()}`,
      password: 's3cret',
    };

    await page.goto('/signup');
    await expect(page).toHaveURL(/\/signup$/);

    await page.locator('[data-test="signup-first-name"] input').fill(newUser.firstName);
    await page.locator('[data-test="signup-last-name"] input').fill(newUser.lastName);
    await page.locator('[data-test="signup-username"] input').fill(newUser.username);
    await page.locator('[data-test="signup-password"] input').fill(newUser.password);
    await page.locator('[data-test="signup-confirmPassword"] input').fill(newUser.password);

    const signupRequest = page.waitForResponse((response) => {
      return response.url().includes('/users') && response.request().method() === 'POST';
    });

    await page.locator('[data-test="signup-submit"]').click();
    await signupRequest;

    await signIn(page, newUser.username, newUser.password);

    await expect(page.locator('[data-test="user-onboarding-dialog"]')).toBeVisible();
    await expect(page.locator('[data-test="nav-top-notifications-count"]')).toBeVisible();

    await page.locator('[data-test="user-onboarding-next"]').click();

    await expect(page.locator('[data-test="user-onboarding-dialog-title"]')).toContainText(
      'Create Bank Account'
    );

    await page.locator('[data-test*="bankName-input"] input').fill('The Best Bank');
    await page.locator('[data-test*="accountNumber-input"] input').fill('123456789');
    await page.locator('[data-test*="routingNumber-input"] input').fill('987654321');

    const createBankAccountRequest = page.waitForResponse((response) => {
      if (!response.url().includes('/graphql')) {
        return false;
      }

      if (response.request().method() !== 'POST') {
        return false;
      }

      const postData = response.request().postData() ?? '';
      return postData.includes('CreateBankAccount');
    });

    await page.locator('[data-test*="submit"]').click();
    await createBankAccountRequest;

    await expect(page.locator('[data-test="user-onboarding-dialog-title"]')).toContainText('Finished');
    await expect(page.locator('[data-test="user-onboarding-dialog-content"]')).toContainText(
      "You're all set!"
    );

    await page.locator('[data-test="user-onboarding-next"]').click();
    await expect(page.locator('[data-test="transaction-list"]')).toBeVisible();

    await signOut(page);
    await expect(page).toHaveURL(/\/signin$/);
  });

  test('should display login errors', async ({ page }) => {
    await page.goto('/');

    const usernameInput = page.locator('[data-test="signin-username"] input');
    const passwordInput = page.locator('[data-test="signin-password"] input');
    const submitButton = page.locator('[data-test="signin-submit"]');

    await usernameInput.fill('User');
    await usernameInput.clear();
    await usernameInput.blur();
    await expect(page.locator('#username-helper-text')).toContainText('Username is required');

    await passwordInput.fill('abc');
    await passwordInput.blur();
    await expect(page.locator('#password-helper-text')).toContainText(
      'Password must contain at least 4 characters'
    );

    await expect(submitButton).toBeDisabled();
  });

  test('should display signup errors', async ({ page }) => {
    await page.goto('/signup');

    const firstNameInput = page.locator('[data-test="signup-first-name"] input');
    const lastNameInput = page.locator('[data-test="signup-last-name"] input');
    const usernameInput = page.locator('[data-test="signup-username"] input');
    const passwordInput = page.locator('[data-test="signup-password"] input');
    const confirmPasswordInput = page.locator('[data-test="signup-confirmPassword"] input');
    const submitButton = page.locator('[data-test="signup-submit"]');

    await firstNameInput.fill('First');
    await firstNameInput.clear();
    await firstNameInput.blur();
    await expect(page.locator('#firstName-helper-text')).toContainText('First Name is required');

    await lastNameInput.fill('Last');
    await lastNameInput.clear();
    await lastNameInput.blur();
    await expect(page.locator('#lastName-helper-text')).toContainText('Last Name is required');

    await usernameInput.fill('User');
    await usernameInput.clear();
    await usernameInput.blur();
    await expect(page.locator('#username-helper-text')).toContainText('Username is required');

    await passwordInput.fill('password');
    await passwordInput.clear();
    await passwordInput.blur();
    await expect(page.locator('#password-helper-text')).toContainText('Enter your password');

    await confirmPasswordInput.fill('DIFFERENT PASSWORD');
    await confirmPasswordInput.blur();
    await expect(page.locator('#confirmPassword-helper-text')).toContainText('Password does not match');

    await expect(submitButton).toBeDisabled();
  });

  test('should error for an invalid user', async ({ page }) => {
    await signIn(page, 'invalidUserName', 'invalidPa$$word');

    await expect(page.locator('[data-test="signin-error"]')).toHaveText(
      'Username or password is invalid'
    );
  });

  test('should error for an invalid password for existing user', async ({ page }) => {
    const user = getSeededUser();

    await signIn(page, user.username, 'INVALID');

    await expect(page.locator('[data-test="signin-error"]')).toHaveText(
      'Username or password is invalid'
    );
  });
});