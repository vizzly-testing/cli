import assert from 'node:assert';
import { describe, it } from 'node:test';
import { isValidBrowserUrl } from './browser.js';

describe('utils/browser', () => {
  describe('isValidBrowserUrl', () => {
    it('should accept http:// URLs', () => {
      assert.strictEqual(isValidBrowserUrl('http://localhost:3000'), true);
      assert.strictEqual(isValidBrowserUrl('http://example.com/path'), true);
    });

    it('should accept https:// URLs', () => {
      assert.strictEqual(isValidBrowserUrl('https://example.com'), true);
      assert.strictEqual(
        isValidBrowserUrl('https://localhost:8080/report'),
        true
      );
    });

    it('opens local HTML only in the report workflow', () => {
      for (let file of [
        'file:///tmp/my%20report/index.html',
        'file:///C:/Users/report.html',
      ]) {
        assert.equal(isValidBrowserUrl(file), false);
        assert.equal(isValidBrowserUrl(file, { localReport: true }), true);
      }
      for (let file of [
        'file://other.test/share/report.html',
        'file:///tmp/file.txt',
        'https://example.test/report.html',
      ]) {
        assert.equal(isValidBrowserUrl(file, { localReport: true }), false);
      }
    });

    it('rejects malformed or credential-bearing web links', () => {
      for (let url of [
        'https://',
        'https://user@example.test',
        'https://example.test/line\nbreak',
      ]) {
        assert.equal(isValidBrowserUrl(url), false);
      }
    });

    it('should reject javascript: URLs', () => {
      assert.strictEqual(isValidBrowserUrl('javascript:alert(1)'), false);
      assert.strictEqual(isValidBrowserUrl('javascript:void(0)'), false);
    });

    it('should reject data: URLs', () => {
      assert.strictEqual(
        isValidBrowserUrl('data:text/html,<script>alert(1)</script>'),
        false
      );
      assert.strictEqual(isValidBrowserUrl('data:image/png;base64,abc'), false);
    });

    it('should reject command injection attempts', () => {
      assert.strictEqual(isValidBrowserUrl('& calc.exe'), false);
      assert.strictEqual(isValidBrowserUrl('| notepad.exe'), false);
      assert.strictEqual(isValidBrowserUrl('; rm -rf /'), false);
      assert.strictEqual(isValidBrowserUrl('$(whoami)'), false);
    });

    it('should reject empty strings', () => {
      assert.strictEqual(isValidBrowserUrl(''), false);
    });

    it('should reject non-string inputs', () => {
      assert.strictEqual(isValidBrowserUrl(null), false);
      assert.strictEqual(isValidBrowserUrl(undefined), false);
      assert.strictEqual(isValidBrowserUrl(123), false);
      assert.strictEqual(isValidBrowserUrl({}), false);
    });
  });
});
