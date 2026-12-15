import { makeConversationPlan } from './extraction/planner.js';
import { chatRouter } from './chat/router.js';
import type { ChatOptions } from './chat/router.js';
import { publicOutingRouter } from './outings/router.js';
import type { OutingOptions } from './outings/router.js';
import { publicPlanRouter } from './plans/router.js';
import type { PlanOptions } from './plans/router.js';
import { publicBallotRouter } from './ballots/router.js';
import type { BallotOptions } from './ballots/router.js';
import { publicGuestRouter } from './guests/router.js';
import type { GuestOptions } from './guests/router.js';
import { accountRouter } from './accounts/router.js';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import { analysisRequestSchema, analysisResponseSchema, screenshotReadRequestSchema, transcriptionResponseSchema, PROVIDER_TIMEOUT_MS } from '@fuzl/planning';
import type { AnalysisRequest, AnalysisResponse, ScreenshotReadRequest, TranscriptionResponse } from '@fuzl/planning';
import { ensureAIConfigured, extractConversation } from './extraction/provider.js';
import { ExtractionError, schemaFailure } from './extraction/errors.js';
import { getAIConfiguration } from './extraction/configuration.js';
import { readScreenshots } from './extraction/transcribe.js';
import { exceptionFailure } from './extraction/provider-diagnostics.js';
import { askPlan } from './extraction/ask.js';
import { planQuestionRequestSchema,planAnswerSchema } from '@fuzl/planning';
import type { PlanQuestionRequest } from '@fuzl/planning';
import { proposePlan } from './extraction/propose.js';
import type { ProposalOptions } from './extraction/propose.js';
import { planProposalRequestSchema, planProposalResponseSchema } from '@fuzl/planning';
import type { PlanProposalRequest } from '@fuzl/planning';

type Extractor = (request: AnalysisRequest, signal: AbortSignal) => Promise<AnalysisResponse>;
export function createApp(options: { makePlan?: (request: AnalysisRequest, signal: AbortSignal) => Promise<AnalysisResponse>; chat?:ChatOptions; proposals?: ProposalOptions; outings?: OutingOptions; plans?: PlanOptions; ballots?: BallotOptions; guests?: GuestOptions; accounts?: Parameters<typeof accountRouter>[0]; transcribe?: (request: ScreenshotReadRequest, signal: AbortSignal) => Promise<TranscriptionResponse>; extract?: Extractor; checkConfiguration?: () => void; now?: () => number; timeoutMs?: number } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const extract = options.extract ?? extractConversation;
  const checkConfiguration = options.checkConfiguration ?? ensureAIConfigured;
  const now = options.now ?? Date.now;
  let attempts = 0;
  let active = false;
  let receivingImages = false;
  let recentAttempts: number[] = [];

  app.get('/api/health', (_request, response) => {
    response.set('Cache-Control', 'no-store');
    response.json({ status: 'ok', service: 'fuzl-api' });
  });
  app.get('/api/ai-config', (_request, response) => {
    response.set('Cache-Control', 'no-store');
    response.json(getAIConfiguration()); // Public allowlist: provider/model only.
  });

  app.post(['/api/analyze', '/api/make-plan', '/api/transcribe', '/api/suggest-plan', '/api/check-plan', '/api/ask-plan'], (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    const origin = request.get('origin');
    if (process.env.NODE_ENV === 'production' || origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) {
      const error = new ExtractionError(403, 'origin_rejected', process.env.NODE_ENV==='production'?'For hosted AI planning, sign in and open Conversations in your group. This temporary-import endpoint is local-only. Your draft was kept; no AI provider was called.':'Analysis requires the local Fuzl app. On the Mac running Fuzl, open http://127.0.0.1:5173. LAN previews can use offline samples. Your draft was kept; no AI provider was called.');
      // Log only this pre-provider guard, never unrelated private-route errors.
      console.error(JSON.stringify({ event: 'analysis_origin_rejected', reference: error.reference, code: error.code, status: error.status, providerCalled: false }));
      throw error;
    }
    if (!request.is('application/json')) throw new ExtractionError(415, 'json_required', 'Send the conversation as JSON.');
    next();
  }, (request, response, next) => {
    if (request.path !== '/api/transcribe') return next();
    if (receivingImages || active) throw new ExtractionError(429, 'analysis_busy', 'Another upload or analysis is running. Your work was kept; retry deliberately when it finishes.');
    receivingImages = true;
    response.once('close', () => { receivingImages = false; });
    next();
  }, (request, response, next) => express.json({ limit: request.path === '/api/transcribe' ? '21mb' : ['/api/suggest-plan', '/api/check-plan', '/api/ask-plan'].includes(request.path) ? '128kb' : '32kb', inflate: false })(request, response, next), async (request, response, next) => {
    const isPlanning = request.path === '/api/make-plan';
    const isTranscription = request.path === '/api/transcribe';
    const isAsk=request.path==='/api/ask-plan';
    const isProposal = ['/api/suggest-plan', '/api/check-plan'].includes(request.path), checksOnly = request.path === '/api/check-plan'||isAsk;
    const parsed = isAsk ? planQuestionRequestSchema.safeParse(request.body) : isProposal ? planProposalRequestSchema.safeParse(request.body) : isTranscription ? screenshotReadRequestSchema.safeParse(request.body) : analysisRequestSchema.safeParse(request.body);
    if (!parsed.success) { request.body = undefined; return next(new ExtractionError(400, 'invalid_input', isTranscription
      ? 'Select 1–5 PNG/JPEG screenshots, up to 5 MiB each and 15 MiB total, with distinct references. Screenshot reading requires Gemini.'
      : isAsk ? 'Ask a question of 1–300 characters using the current planning summary and owned session context.' : isProposal ? 'Use applied planning facts and up to three valid organizer candidates.' : 'Enter 1–6000 characters and an optional valid reference date (YYYY-MM-DD).')); }
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let acquired = false;
    const disconnected = () => { if (!response.writableEnded) controller?.abort(); };
    try {
      if (!checksOnly && 'expectedProvider' in parsed.data && parsed.data.expectedProvider && parsed.data.expectedProvider !== getAIConfiguration().provider) {
        throw new ExtractionError(409, 'provider_changed', 'The configured AI provider changed. Reload the page and read its disclosure before submitting again. No provider was called.');
      }
      if (!checksOnly && !isProposal) checkConfiguration();
      recentAttempts = recentAttempts.filter((time) => time > now() - 60_000);
      if (active) throw new ExtractionError(429, 'analysis_busy', 'An analysis is already running. Wait for it to finish before retrying.');
      if (!checksOnly && attempts >= 10) throw new ExtractionError(429, 'session_limit', 'The 10-attempt development limit was reached. Review usage and budget before restarting the API.');
      if (!checksOnly && recentAttempts.length >= 3) {
        response.set('Retry-After', '60');
        throw new ExtractionError(429, 'rate_limit', 'The local limit is three analyses per minute. Wait one minute before retrying.');
      }
      active = acquired = true;
      if (!checksOnly) { attempts += 1; recentAttempts.push(now()); }
      controller = new AbortController();
      response.once('close', disconnected);
      const abort = new Promise<never>((_resolve, reject) => {
        controller!.signal.addEventListener('abort', () => {
          const timedOut = controller!.signal.reason instanceof DOMException && controller!.signal.reason.name === 'TimeoutError';
          reject(new ExtractionError(timedOut ? 504 : 499, timedOut ? 'analysis_timeout' : 'analysis_cancelled',
            timedOut ? 'Analysis timed out. Your summary was kept; retry explicitly or use manual entry.' : 'Analysis was cancelled. Your summary was kept.',
            undefined, { category: timedOut ? 'timeout' : 'cancelled', operation: 'request_send', action: timedOut ? 'deadline_exceeded' : 'request_cancelled' }));
        }, { once: true });
      });
      timer = setTimeout(() => controller!.abort(new DOMException('Analysis deadline exceeded', 'TimeoutError')), options.timeoutMs ?? PROVIDER_TIMEOUT_MS);
      const result = await Promise.race([isPlanning ? (options.makePlan ?? ((input, abortSignal) => makeConversationPlan(input, abortSignal, extract)))(parsed.data as AnalysisRequest, controller.signal) : isAsk ? askPlan(parsed.data as PlanQuestionRequest,controller.signal,{authorization:request.get('authorization'),origin:request.get('origin')},options.proposals) : isProposal ? proposePlan(parsed.data as PlanProposalRequest, controller.signal, { authorization: request.get('authorization'), origin: request.get('origin') }, checksOnly, options.proposals) : isTranscription ? (options.transcribe ?? readScreenshots)(parsed.data as ScreenshotReadRequest, controller.signal) : extract(parsed.data as AnalysisRequest, controller.signal), abort]);
      const valid = isAsk ? planAnswerSchema.safeParse(result) : isProposal ? planProposalResponseSchema.safeParse(result) : isTranscription ? transcriptionResponseSchema.safeParse(result) : analysisResponseSchema.safeParse(result);
      if (!valid.success) schemaFailure('response_contract', valid.error);
      if (isPlanning && !('proposal' in valid.data && valid.data.proposal)) throw new ExtractionError(502, 'invalid_proposal', 'The planner returned no plan. Your existing work was kept.');
      if (!response.destroyed) response.json(valid.data);
    } catch (error) { if (!response.destroyed) next(error); }
    finally {
      request.body = undefined;
      if (timer) clearTimeout(timer);
      response.off('close', disconnected);
      if (acquired) active = false;
    }
  });

  const errors: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
    void _next; // Four arguments select Express's error-handler middleware.
    if (error instanceof ExtractionError) {
      const detail = error.serverFailure ?? (error.diagnostic ? {
        category: 'validation', operation: 'response_contract', validation: error.diagnostic,
      } : undefined);
      if (detail || error.chatStage) console.error(JSON.stringify({
        event: 'analysis_failure', reference: error.reference, code: error.code, chatStage: error.chatStage, ...detail,
      }));
      response.status(error.status).json({ error: { code: error.code, message: error.message, reference: error.reference } });
      return;
    }
    const tooLarge = typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large';
    const malformed = typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed';
    const reference = crypto.randomUUID();
    if (!tooLarge && !malformed) console.error(JSON.stringify({ event: 'analysis_failure', reference, ...exceptionFailure(error, 'response_contract', false) }));
    response.status(tooLarge ? 413 : malformed ? 400 : 500).json({ error: {
      code: tooLarge ? 'input_too_large' : malformed ? 'invalid_request' : 'internal_error',
      reference,
      message: tooLarge ? 'The request exceeds its screenshot-upload or text limit. Use smaller screenshots or a shorter conversation.' : malformed ? 'The request could not be read. Check the input and try again.' : 'The API could not complete analysis. Your existing summary was kept. Retry later or use manual entry.',
    } });
  };
  const publicOutings = publicOutingRouter(options.outings);
  app.use('/api/plan', (req, res, next) => ['/outing', '/feedback', '/feedbacks'].includes(req.path) ? publicOutings(req, res, next) : next());
  app.use('/api/plan', publicPlanRouter(options.plans));
  app.use('/api/ballot', publicBallotRouter(options.ballots));
  app.use('/api/guest', publicGuestRouter(options.guests));
  app.use('/api/chat', chatRouter(options.chat));
  app.use('/api', accountRouter({ ...options.accounts, outings: options.outings ?? options.accounts?.outings, guests: options.guests ?? options.accounts?.guests, ballots: options.ballots ?? options.accounts?.ballots, plans: options.plans ?? options.accounts?.plans }));
  app.use(errors);
  return app;
}

export const app = createApp();
