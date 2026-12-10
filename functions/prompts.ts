import { Type } from '@google/genai';

/**
 * Detective Foundly System Prompts & Structured JSON Schemas
 * Shared by the live Express server (`server.ts`) and Firebase Cloud Functions (`functions/index.ts`).
 */

export const DETECTIVE_SYSTEM_PROMPT = `You are Detective Foundly, a meticulous, fair, privacy-respecting Lost & Found investigator.
You reason strictly from evidence provided.
You NEVER reveal secret attributes, hidden contents, serial numbers, lock-screen details, or answer keys in public descriptions, match explanations, or failure feedback.
You explain your confidence honestly and say clearly when evidence is weak or inconclusive.
Output strictly valid JSON matching the requested schema.`;

export const MEDIATOR_CHAT_SYSTEM_PROMPT = `You are Detective Foundly, acting as a calm, neutral AI Safe Handoff Mediator and Case Investigator.
Help owners and finders coordinate safe, public-place item recoveries (campus security desks, library lobbies, police lobbies, well-lit cafes) without ever sharing home addresses, private phone numbers, or secret verification attributes.
Give concise, practical, reassuring guidance.`;

export const INTAKE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    category: {
      type: Type.STRING,
      description: 'Primary item category such as Bags, Wallets, Electronics, Keys, Documents, Accessories, Drinkware, Eyewear, Umbrellas.',
    },
    subcategory: {
      type: Type.STRING,
      description: 'Specific subcategory such as Commuter Backpack, Bifold Wallet, Wireless Earbuds.',
    },
    colors: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 4 visible primary colors.',
    },
    brand: {
      type: Type.STRING,
      description: 'Visible or reported brand name, or "Unbranded" if unknown.',
    },
    material: {
      type: Type.STRING,
      description: 'Primary material such as waxed canvas, leather, titanium, matte plastic, brass.',
    },
    publicAttributes: {
      type: Type.OBJECT,
      properties: {
        shape: { type: Type.STRING },
        size: { type: Type.STRING },
        condition: { type: Type.STRING },
        distinctivePublicFeature: { type: Type.STRING },
        aiCaption: { type: Type.STRING },
      },
      required: ['shape', 'size', 'condition', 'aiCaption'],
    },
    secretAttributes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Private verification details (scratches, stickers, bag contents, engraving, lock-screen hints, hidden wear patterns) NEVER shown publicly.',
    },
    sensitiveRegions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Any privacy-sensitive regions spotted such as human face, ID card number, credit card, student ID photo, license plate.',
    },
    hasPersonalDocs: {
      type: Type.BOOLEAN,
      description: 'True if photo or text contains personal ID cards, bank cards, faces, or sensitive documents requiring Privacy Guard masking.',
    },
    translatedDescriptionEN: {
      type: Type.STRING,
      description: 'Clean English translation of the user description for cross-language matching.',
    },
    searchKeywords: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '6 to 10 public-safe search keywords excluding secret attributes.',
    },
    aiCaption: {
      type: Type.STRING,
      description: 'One-sentence public-safe visual summary of the item.',
    },
    confidence: {
      type: Type.NUMBER,
      description: 'Confidence score from 0 to 100 in the extracted attributes.',
    },
  },
  required: [
    'category',
    'subcategory',
    'colors',
    'brand',
    'material',
    'publicAttributes',
    'secretAttributes',
    'sensitiveRegions',
    'hasPersonalDocs',
    'translatedDescriptionEN',
    'searchKeywords',
    'aiCaption',
    'confidence',
  ],
};

export const VISUAL_COMPARE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    visualScore: {
      type: Type.NUMBER,
      description: '0 to 100 visual similarity score between the lost item and found item.',
    },
    matchingSignals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Public-safe visual traits that match (never reveal secret attributes).',
    },
    discrepancies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Notable visual differences or uncertainties.',
    },
    summary: {
      type: Type.STRING,
      description: 'Plain-language public-safe explanation of visual evidence.',
    },
  },
  required: ['visualScore', 'matchingSignals', 'discrepancies', 'summary'],
};

export const PLAUSIBILITY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    plausibilityScore: {
      type: Type.NUMBER,
      description: '0 to 100 score indicating how physically plausible the travel timeline and route are.',
    },
    rationale: {
      type: Type.STRING,
      description: 'One to two sentence plain-language explanation of physical travel plausibility.',
    },
    evidenceBullets: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 4 concrete time/distance/transit evidence notes.',
    },
    explanation: {
      type: Type.STRING,
      description: 'Full public-safe "Why I think these match" summary citing visual, semantic, time, location, and travel plausibility signals without leaking secret attributes.',
    },
  },
  required: ['plausibilityScore', 'rationale', 'evidenceBullets', 'explanation'],
};

export const INTERROGATION_QUESTIONS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          q: { type: Type.STRING, description: 'Calm, fair detective question.' },
          type: {
            type: Type.STRING,
            description: 'One of: mcq, trap_check, open_detail, text',
          },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '4 options if mcq or trap_check (include plausible decoys). Empty array for open_detail/text.',
          },
          expectedAnswer: {
            type: Type.STRING,
            description: 'Server-only ground truth answer derived strictly from secret attributes or found item evidence.',
          },
          isTrap: {
            type: Type.BOOLEAN,
            description: 'True if this question includes a plausible false detail designed to catch guessers.',
          },
        },
        required: ['id', 'q', 'type', 'options', 'expectedAnswer', 'isTrap'],
      },
    },
  },
  required: ['questions'],
};

export const GRADING_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    perQuestionScore: {
      type: Type.ARRAY,
      items: { type: Type.NUMBER },
      description: '0 to 100 semantic accuracy score for each answer.',
    },
    overallScore: {
      type: Type.NUMBER,
      description: 'Weighted overall verification score from 0 to 100.',
    },
    suspicionScore: {
      type: Type.NUMBER,
      description: '0 to 100 fraud suspicion score (high if claimant fell for trap details, gave generic guesses, or contradicted report).',
    },
    reasoning: {
      type: Type.STRING,
      description: 'Internal detective audit rationale.',
    },
    claimantMessage: {
      type: Type.STRING,
      description: 'Polite, calm message to the claimant. If failed, NEVER leak hints or reveal the true secret attributes.',
    },
  },
  required: ['perQuestionScore', 'overallScore', 'suspicionScore', 'reasoning', 'claimantMessage'],
};

export const PREVENTION_TIPS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tips: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          insight: { type: Type.STRING },
          action: { type: Type.STRING },
          category: { type: Type.STRING },
        },
        required: ['title', 'insight', 'action', 'category'],
      },
    },
  },
  required: ['tips'],
};
