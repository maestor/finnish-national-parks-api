import { createRoute, z } from '@hono/zod-openapi';
import { errorSchema } from '../contracts/common.js';
import { areaReferenceSchema } from '../contracts/park-areas.js';
import {
  adminHomeFeaturedParkResponseSchema,
  adminHomeFeaturedVisitResponseSchema,
  adminParkVisibilityResponseSchema,
  adminParkVisitsResponseSchema,
  adminSingleParkVisibilityResponseSchema,
  adminVisitListResponseSchema,
  adminVisitWithParkSchema,
  combinedSearchResponseSchema,
  completeDirectVisitImageUploadRequestSchema,
  completeDirectVisitImageUploadResponseSchema,
  createVisitRequestSchema,
  directVisitImageUploadPlanSchema,
  directVisitImageUploadRequestSchema,
  homeFeaturedParkSelectionSchema,
  homeFeaturedVisitSelectionSchema,
  parkDetailSchema,
  parkFeaturedImageResponseSchema,
  parkFeaturedImageSettingsSchema,
  parkImageCandidatesResponseSchema,
  parkListResponseSchema,
  parkSearchResponseSchema,
  parkVisitsResponseSchema,
  publicHomeSummaryResponseSchema,
  publicMapSummaryResponseSchema,
  reorderVisitImagesRequestSchema,
  updateParkFeaturedImageRequestSchema,
  updateParkRemovedRequestSchema,
  updateParkRequestSchema,
  updateVisitRequestSchema,
  visitImageSchema,
  visitListResponseSchema,
  visitSchema,
  visitTimelineResponseSchema,
  visitWithParkSchema
} from '../contracts/parks.js';
import { parkWeatherSchema } from '../contracts/weather.js';
import { supportedParkCategorySlugs, supportedParkTypeSlugs } from '../parks/park-types.js';

export const listParksRoute = createRoute({
  method: 'get',
  path: '/api/parks',
  tags: ['Catalog'],
  security: [{ bearerAuth: [] }],
  request: {
    query: z.object({
      category: z.enum(supportedParkCategorySlugs).optional(),
      type: z.enum(supportedParkTypeSlugs).optional()
    })
  },
  responses: {
    200: {
      description: 'Catalog park list',
      content: {
        'application/json': {
          schema: parkListResponseSchema
        }
      }
    },
    304: {
      description: 'Catalog park list not modified'
    }
  }
});

export const getParkRoute = createRoute({
  method: 'get',
  path: '/api/parks/{slug}',
  tags: ['Catalog'],
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({
      slug: z.string()
    }),
    query: z.object({
      includeBoundary: z.enum(['true', 'false']).optional()
    })
  },
  responses: {
    200: {
      description: 'Catalog park detail',
      content: {
        'application/json': {
          schema: parkDetailSchema
        }
      }
    },
    304: {
      description: 'Catalog park detail not modified'
    },
    404: {
      description: 'Park was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const getParkWeatherRoute = createRoute({
  method: 'get',
  path: '/api/parks/{slug}/weather',
  tags: ['Catalog'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ slug: z.string() }) },
  responses: {
    200: {
      description:
        'Available park weather. Precipitation is millimetres over the hour ending at the reported time. Observed -1 is dry and observed 0 is trace. Forecast 0 is dry.',
      content: { 'application/json': { schema: parkWeatherSchema } }
    },
    404: {
      description: 'Park was not found',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const updateParkRoute = createRoute({
  method: 'patch',
  path: '/api/parks/{slug}',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      slug: z.string()
    }),
    body: {
      content: {
        'application/json': {
          schema: updateParkRequestSchema
        }
      }
    }
  },
  responses: {
    200: {
      description: 'Updated park detail',
      content: {
        'application/json': {
          schema: parkDetailSchema.extend({ mainPark: areaReferenceSchema.optional() })
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Park was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    409: {
      description: 'Requested park slug is already in use',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Invalid park update payload',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const listParkSearchRoute = createRoute({
  method: 'get',
  path: '/api/parks/search',
  tags: ['Catalog'],
  security: [{ bearerAuth: [] }],
  request: {
    query: z.object({
      category: z.enum(supportedParkCategorySlugs).optional(),
      type: z.enum(supportedParkTypeSlugs).optional()
    })
  },
  responses: {
    200: {
      description: 'Lightweight catalog park search list',
      content: {
        'application/json': {
          schema: parkSearchResponseSchema
        }
      }
    },
    304: {
      description: 'Catalog park search list not modified'
    }
  }
});

export const listCombinedSearchRoute = createRoute({
  method: 'get',
  path: '/api/search',
  tags: ['Catalog'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Lightweight public park and trip search index',
      content: {
        'application/json': {
          schema: combinedSearchResponseSchema
        }
      }
    }
  }
});

export const listAdminParkVisibilityRoute = createRoute({
  method: 'get',
  path: '/api/admin/parks/visibility',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  responses: {
    200: {
      description: 'Lightweight parks and effective trail links for admin visibility management',
      content: {
        'application/json': {
          schema: adminParkVisibilityResponseSchema
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const getAdminParkVisibilityRoute = createRoute({
  method: 'get',
  path: '/api/admin/parks/{slug}/visibility',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: { params: z.object({ slug: z.string() }) },
  responses: {
    200: {
      description: 'Standalone visibility controls available for the requested park',
      content: { 'application/json': { schema: adminSingleParkVisibilityResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth not configured',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getParkVisitsRoute = createRoute({
  method: 'get',
  path: '/api/parks/{slug}/visits',
  tags: ['Visits'],
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({
      slug: z.string()
    })
  },
  responses: {
    200: {
      description: 'Park visit history with stable public media URLs',
      content: {
        'application/json': {
          schema: parkVisitsResponseSchema
        }
      }
    },
    404: {
      description: 'Park was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const getAdminParkVisitsRoute = createRoute({
  method: 'get',
  path: '/api/admin/parks/{slug}/visits',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({ slug: z.string() })
  },
  responses: {
    200: {
      description: 'Admin park visit history including drafts',
      content: { 'application/json': { schema: adminParkVisitsResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    404: {
      description: 'Park was not found',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getAdminHomeFeaturedVisitRoute = createRoute({
  method: 'get',
  path: '/api/admin/home-featured-visit',
  tags: ['Frontend'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  responses: {
    200: {
      description: 'Saved selection and eligible published visits',
      content: { 'application/json': { schema: adminHomeFeaturedVisitResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'Authentication unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const updateAdminHomeFeaturedVisitRoute = createRoute({
  method: 'patch',
  path: '/api/admin/home-featured-visit',
  tags: ['Frontend'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    body: { content: { 'application/json': { schema: homeFeaturedVisitSelectionSchema } } }
  },
  responses: {
    200: {
      description: 'Saved selection',
      content: { 'application/json': { schema: homeFeaturedVisitSelectionSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    422: {
      description: 'Visit is not public',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'Authentication unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getAdminHomeFeaturedParkRoute = createRoute({
  method: 'get',
  path: '/api/admin/home-featured-park',
  tags: ['Frontend'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  responses: {
    200: {
      description: 'Saved selection and eligible repeatedly visited parks',
      content: { 'application/json': { schema: adminHomeFeaturedParkResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'Authentication unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const updateAdminHomeFeaturedParkRoute = createRoute({
  method: 'patch',
  path: '/api/admin/home-featured-park',
  tags: ['Frontend'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    body: { content: { 'application/json': { schema: homeFeaturedParkSelectionSchema } } }
  },
  responses: {
    200: {
      description: 'Saved selection',
      content: { 'application/json': { schema: homeFeaturedParkSelectionSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    422: {
      description: 'Park is not eligible',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'Authentication unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getPublicHomeSummaryRoute = createRoute({
  method: 'get',
  path: '/api/home-summary',
  tags: ['Frontend'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Frontend visit summary for the home page',
      content: {
        'application/json': {
          schema: publicHomeSummaryResponseSchema
        }
      }
    },
    304: {
      description: 'Home summary not modified'
    }
  }
});

export const getPublicMapSummaryRoute = createRoute({
  method: 'get',
  path: '/api/map-summary',
  tags: ['Frontend'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Frontend park and visit summary for the map page with stable public media URLs',
      content: {
        'application/json': {
          schema: publicMapSummaryResponseSchema
        }
      }
    },
    304: {
      description: 'Map summary not modified'
    }
  }
});

export const listVisitsTimelineRoute = createRoute({
  method: 'get',
  path: '/api/visits-timeline',
  tags: ['Frontend'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Frontend visits timeline dataset',
      content: {
        'application/json': {
          schema: visitTimelineResponseSchema
        }
      }
    },
    304: {
      description: 'Visits timeline not modified'
    }
  }
});

export const listVisitsRoute = createRoute({
  method: 'get',
  path: '/api/visits',
  tags: ['Visits'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Visit list',
      content: {
        'application/json': {
          schema: visitListResponseSchema
        }
      }
    }
  }
});

export const getVisitRoute = createRoute({
  method: 'get',
  path: '/api/visits/{id}',
  tags: ['Visits'],
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    })
  },
  responses: {
    200: {
      description: 'Visit detail',
      content: {
        'application/json': {
          schema: visitWithParkSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const listAdminVisitsRoute = createRoute({
  method: 'get',
  path: '/api/admin/visits',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  responses: {
    200: {
      description: 'Admin visit list including drafts',
      content: { 'application/json': { schema: adminVisitListResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getAdminVisitRoute = createRoute({
  method: 'get',
  path: '/api/admin/visits/{id}',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: { params: z.object({ id: z.coerce.number().int().positive() }) },
  responses: {
    200: {
      description: 'Admin visit detail including drafts',
      content: { 'application/json': { schema: adminVisitWithParkSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    404: {
      description: 'Visit was not found',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const createVisitRoute = createRoute({
  method: 'post',
  path: '/api/parks/{slug}/visits',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      slug: z.string()
    }),
    body: {
      content: {
        'application/json': {
          schema: createVisitRequestSchema
        }
      }
    }
  },
  responses: {
    201: {
      description: 'Created park visit',
      content: {
        'application/json': {
          schema: visitSchema
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Park was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Visit cannot be created for the requested trip or ordering',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const updateParkRemovedRoute = createRoute({
  method: 'patch',
  path: '/api/parks/{slug}/removed',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      slug: z.string()
    }),
    body: {
      content: {
        'application/json': {
          schema: updateParkRemovedRequestSchema
        }
      }
    }
  },
  responses: {
    204: {
      description: 'Updated park removed state'
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Park was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'A linked trail cannot be enabled as a standalone destination',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const updateVisitRoute = createRoute({
  method: 'patch',
  path: '/api/visits/{id}',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    }),
    body: {
      content: {
        'application/json': {
          schema: updateVisitRequestSchema
        }
      }
    }
  },
  responses: {
    200: {
      description: 'Updated park visit',
      content: {
        'application/json': {
          schema: visitSchema
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Visit cannot be assigned to the requested trip or ordering',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const deleteVisitRoute = createRoute({
  method: 'delete',
  path: '/api/visits/{id}',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    })
  },
  responses: {
    204: {
      description: 'Deleted park visit'
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const createVisitImageUploadUrlRoute = createRoute({
  method: 'post',
  path: '/api/visits/{id}/images/upload-url',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    }),
    body: {
      content: {
        'application/json': {
          schema: directVisitImageUploadRequestSchema
        }
      }
    }
  },
  responses: {
    201: {
      description: 'Created a direct upload plan for one visit image',
      content: {
        'application/json': {
          schema: directVisitImageUploadPlanSchema
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    413: {
      description: 'Declared file size exceeds the allowed upload limit',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Invalid upload request',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const completeVisitImageUploadRoute = createRoute({
  method: 'post',
  path: '/api/visits/{id}/images/complete',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    }),
    body: {
      content: {
        'application/json': {
          schema: completeDirectVisitImageUploadRequestSchema
        }
      }
    }
  },
  responses: {
    200: {
      description: 'Returned the existing image for an idempotent direct-upload completion retry',
      content: {
        'application/json': {
          schema: completeDirectVisitImageUploadResponseSchema
        }
      }
    },
    201: {
      description: 'Stored one directly uploaded visit image',
      content: {
        'application/json': {
          schema: completeDirectVisitImageUploadResponseSchema
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    413: {
      description: 'Stored file size exceeds the allowed upload limit',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Upload is missing or invalid',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const uploadVisitImagesRoute = createRoute({
  method: 'post',
  path: '/api/visits/{id}/images',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    }),
    body: {
      content: {
        'multipart/form-data': {
          schema: z.object({
            images: z.any().openapi({ type: 'string', format: 'binary' })
          })
        }
      }
    }
  },
  responses: {
    201: {
      description: 'Uploaded visit images',
      content: {
        'application/json': {
          schema: z.object({
            errors: z.array(
              z.object({
                originalName: z.string(),
                reason: z.string()
              })
            ),
            images: z.array(visitImageSchema)
          })
        }
      }
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    400: {
      description: 'No images provided',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    413: {
      description: 'File too large',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    501: {
      description: 'Server-side multipart uploads are disabled for this runtime',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Invalid file type or all uploads failed',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const deleteVisitImageRoute = createRoute({
  method: 'delete',
  path: '/api/visits/{visitId}/images/{imageId}',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      imageId: z.coerce.number().int(),
      visitId: z.coerce.number().int()
    })
  },
  responses: {
    204: {
      description: 'Deleted visit image'
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Image or visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const reorderVisitImagesRoute = createRoute({
  method: 'patch',
  path: '/api/visits/{id}/images/reorder',
  tags: ['Visits'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({
      id: z.coerce.number().int()
    }),
    body: {
      content: {
        'application/json': {
          schema: reorderVisitImagesRequestSchema
        }
      }
    }
  },
  responses: {
    204: {
      description: 'Reordered visit images'
    },
    401: {
      description: 'Admin session required',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    404: {
      description: 'Visit was not found',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    422: {
      description: 'Invalid image order',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    },
    503: {
      description: 'OAuth not configured',
      content: {
        'application/json': {
          schema: errorSchema
        }
      }
    }
  }
});

export const listAdminParkImagesRoute = createRoute({
  method: 'get',
  path: '/api/admin/parks/{slug}/images',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({ slug: z.string() }),
    query: z.object({
      limit: z.coerce.number().int().min(1).max(100).default(48),
      offset: z.coerce.number().int().min(0).default(0)
    })
  },
  responses: {
    200: {
      description: 'Park image candidates',
      content: { 'application/json': { schema: parkImageCandidatesResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    404: {
      description: 'Park not found',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const getAdminParkFeaturedImageRoute = createRoute({
  method: 'get',
  path: '/api/admin/parks/{slug}/featured-image',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: { params: z.object({ slug: z.string() }) },
  responses: {
    200: {
      description: 'Saved park featured image',
      content: { 'application/json': { schema: parkFeaturedImageSettingsSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    404: {
      description: 'Park not found',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});

export const updateAdminParkFeaturedImageRoute = createRoute({
  method: 'patch',
  path: '/api/admin/parks/{slug}/featured-image',
  tags: ['Parks'],
  security: [{ bearerAuth: [], sessionAuth: [] }],
  request: {
    params: z.object({ slug: z.string() }),
    body: { content: { 'application/json': { schema: updateParkFeaturedImageRequestSchema } } }
  },
  responses: {
    200: {
      description: 'Updated park featured image',
      content: { 'application/json': { schema: parkFeaturedImageResponseSchema } }
    },
    401: {
      description: 'Admin session required',
      content: { 'application/json': { schema: errorSchema } }
    },
    404: {
      description: 'Park not found',
      content: { 'application/json': { schema: errorSchema } }
    },
    422: {
      description: 'Unavailable image',
      content: { 'application/json': { schema: errorSchema } }
    },
    503: {
      description: 'OAuth or storage unavailable',
      content: { 'application/json': { schema: errorSchema } }
    }
  }
});
