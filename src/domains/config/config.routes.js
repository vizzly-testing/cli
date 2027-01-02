import { parseJsonBody } from '../../adapters/http/middleware/json-parser.js';
import {
  sendBodyTooLarge,
  sendError,
  sendServiceUnavailable,
  sendSuccess,
} from '../../adapters/http/middleware/response.js';
import * as output from '../../shared/output.js';
import { serializeDashboardSettings } from './config.serializers.js';
import { isDashboardUpdate } from './config.validations.js';

let settingsScopes = new Map([
  ['/api/config', 'merged'],
  ['/api/config/project', 'project'],
  ['/api/config/global', 'global'],
]);

/**
 * Create config router
 * @param {Object} context - Router context
 * @param {Object} context.configService - Config service
 * @returns {Function} Route handler
 */
export function createConfigRouter({ configService }) {
  return async function handleConfigRoute(req, res, pathname) {
    // Check if config service is available for all config routes
    if (pathname.startsWith('/api/config') && !configService) {
      sendServiceUnavailable(res, 'Config service');
      return true;
    }

    let scope = settingsScopes.get(pathname);
    if (req.method === 'GET' && scope) {
      try {
        let data = await configService.getConfig(scope);
        sendSuccess(res, serializeDashboardSettings(data));
      } catch (error) {
        output.debug('Error fetching settings:', {
          scope,
          error: error.message,
        });
        let label = scope === 'merged' ? 'settings' : `${scope} settings`;
        sendError(res, 500, `Could not load ${label}.`);
      }
      return true;
    }

    if (req.method === 'POST' && (scope === 'project' || scope === 'global')) {
      try {
        let body = await parseJsonBody(req);
        if (
          !isDashboardUpdate(body) ||
          !(await configService.validateConfig(body)).valid
        ) {
          sendError(res, 400, 'Invalid dashboard settings.');
          return true;
        }
        let result = await configService.updateConfig(scope, body);
        sendSuccess(res, {
          success: true,
          ...(scope === 'project' && { path: result.path }),
        });
      } catch (error) {
        if (sendBodyTooLarge(res, error)) return true;
        if (error.code === 'PROJECT_CONFIG_READ_ONLY') {
          sendError(
            res,
            409,
            'Edit the project config file directly to change these settings.'
          );
        } else if (error.code === 'PROJECT_CONFIG_CHANGED') {
          sendError(
            res,
            409,
            'The project config changed before settings could be saved.'
          );
        } else {
          output.debug('Error updating settings:', { error: error.message });
          sendError(res, 500, `Could not save ${scope} settings.`);
        }
      }
      return true;
    }

    // Validate config
    if (req.method === 'POST' && pathname === '/api/config/validate') {
      try {
        let body = await parseJsonBody(req);
        let result = await configService.validateConfig(body);
        sendSuccess(res, result);
        return true;
      } catch (error) {
        if (sendBodyTooLarge(res, error)) return true;
        output.debug('Error validating config:', { error: error.message });
        sendError(res, 500, 'Could not validate settings.');
        return true;
      }
    }

    return false;
  };
}
