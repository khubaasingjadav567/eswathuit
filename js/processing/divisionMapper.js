// ==========================================================================
// Division mapping — spec section 16. Uses division_mapping.json
// (Category -> Division) exclusively; never invents unofficial mappings.
//
// The source ticket field aliased as "Category" carries the District name
// directly (validated 1:1 against the GP-master-derived district for every
// GP-mappable record in PMU_TEAM_1.xlsx). District is therefore taken as
// the (cleaned, upper-cased) Category value, and Division is looked up
// from it.
// ==========================================================================

export const DIVISION_MAPPING_STATUS = {
  MAPPED: 'Mapped',
  UNMAPPED: 'Unmapped Category',
  NOT_APPLICABLE: 'Not Applicable',
};

const UNUSABLE_CATEGORY_VALUES = new Set(['', '(NO CATEGORY)', 'GENERAL', 'NULL', 'N/A']);

export function mapDivisionFromCategory(categoryUpper, categoryToDivision) {
  const cat = String(categoryUpper ?? '').trim().toUpperCase();

  if (!cat || UNUSABLE_CATEGORY_VALUES.has(cat)) {
    return { district: null, division: null, divisionMappingStatus: DIVISION_MAPPING_STATUS.NOT_APPLICABLE };
  }

  const division = categoryToDivision.get(cat);
  if (!division) {
    return { district: cat, division: null, divisionMappingStatus: DIVISION_MAPPING_STATUS.UNMAPPED };
  }

  return { district: cat, division, divisionMappingStatus: DIVISION_MAPPING_STATUS.MAPPED };
}
