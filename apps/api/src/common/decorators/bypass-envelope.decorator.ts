import { SetMetadata } from '@nestjs/common';

export const BYPASS_ENVELOPE_KEY = 'salesflow:bypass_envelope';

/**
 * Marks a controller or handler to return raw payload without wrapping in ApiSuccessEnvelope.
 * Intended for standard health/metrics probes (e.g., Terminus).
 */
export const BypassEnvelope = () => SetMetadata(BYPASS_ENVELOPE_KEY, true);
