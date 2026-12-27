import { parseJsonBody } from '../../adapters/http/middleware/json-parser.js';
import {
  sendError,
  sendServiceUnavailable,
  sendSuccess,
} from '../../adapters/http/middleware/response.js';
import * as output from '../../shared/output.js';
import { serializeDashboardSettings } from './config.serializers.js';

/**
 * Config Router
 * Handles configuration management endpoints
 */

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

    // Get merged config with sources
    if (req.method === 'GET' && pathname === '/api/config') {
      try {
        let configData = await configService.getConfig('merged');
        sendSuccess(res, serializeDashboardSettings(configData));
        return true;
      } catch (error) {
        output.debug('Error fetching config:', { error: error.message });
        sendError(res, 500, 'Could not load settings.');
        return true;
      }
    }

    // Get project-level config
    if (req.method === 'GET' && pathname === '/api/config/project') {
      try {
        let configData = await configService.getConfig('project');
        sendSuccess(res, serializeDashboardSettings(configData));
        return true;
      } catch (error) {
        output.debug('Error fetching project config:', {
          error: error.message,
        });
        sendError(res, 500, 'Could not load project settings.');
        return true;
      }
    }

    // Get global config
    if (req.method === 'GET' && pathname === '/api/config/global') {
      try {
        let configData = await configService.getConfig('global');
        sendSuccess(res, serializeDashboardSettings(configData));
        return true;
      } catch (error) {
        output.debug('Error fetching global config:', { error: error.message });
        sendError(res, 500, 'Could not load global settings.');
        return true;
      }
    }

    // Update project config
    if (req.method === 'POST' && pathname === '/api/config/project') {
      try {
        let body = await parseJsonBody(req);
        let result = await configService.updateConfig('project', body);
        sendSuccess(res, { success: true, path: result.path });
        return true;
      } catch (error) {
        if (error.code === 'PROJECT_CONFIG_READ_ONLY') {
          sendError(
            res,
            409,
            'Edit the project config file directly to change these settings.'
          );
          return true;
        }
        if (error.code === 'PROJECT_CONFIG_CHANGED') {
          sendError(
            res,
            409,
            'The project config changed before settings could be saved.'
          );
          return true;
        }
        output.debug('Error updating project config:', {
          error: error.message,
        });
        sendError(res, 500, 'Could not save project settings.');
        return true;
      }
    }

    // Update global config
    if (req.method === 'POST' && pathname === '/api/config/global') {
      try {
        let body = await parseJsonBody(req);
        await configService.updateConfig('global', body);
        sendSuccess(res, { success: true });
        return true;
      } catch (error) {
        output.debug('Error updating global config:', { error: error.message });
        sendError(res, 500, 'Could not save global settings.');
        return true;
      }
    }

    // Validate config
    if (req.method === 'POST' && pathname === '/api/config/validate') {
      try {
        let body = await parseJsonBody(req);
        let result = await configService.validateConfig(body);
        sendSuccess(res, result);
        return true;
      } catch (error) {
        output.debug('Error validating config:', { error: error.message });
        sendError(res, 500, 'Could not validate settings.');
        return true;
      }
    }

    return false;
  };
}
