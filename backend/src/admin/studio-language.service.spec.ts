import { AdminStudioLanguageController, StudioLanguageController, StudioLanguageService, StudioLanguageSettingsSchema, normalizeTranslationChanges } from './studio-language.service';
import { UserType } from 'src/user/entities/user.entity';
import { ROLES_KEY } from 'src/lib/roles.decorator';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from 'src/lib/auth.guard';
import { RolesGuard } from 'src/lib/roles.guard';
import { model } from 'mongoose';

describe('Studio language overrides', () => {
  it('restricts translation changes to authenticated admins', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminStudioLanguageController)).toEqual([UserType.ADMIN]);
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminStudioLanguageController)).toEqual([AuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(GUARDS_METADATA, StudioLanguageController)).toEqual([AuthGuard]);
  });
  it('normalizes keys, preserves placeholders and rejects duplicates or invalid updates', () => {
    const [entry] = normalizeTranslationChanges([{key:'  Add   {0} ', value:'  custom {0} '}]);
    expect(entry.key).toBe('Add {0}');
    expect(entry.value).toBe('custom {0}');
    expect(entry.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(() => normalizeTranslationChanges([{key:'Add {0}', value:'missing'}])).toThrow();
    expect(() => normalizeTranslationChanges([{key:'Name',value:'one'},{key:' Name ',value:'two'}])).toThrow();
    expect(() => normalizeTranslationChanges([{key:'Name',value:7}])).toThrow();
  });
  it('patches and resets individual MongoDB keys without replacing unrelated overrides', async () => {
    const mock = { updateOne:jest.fn().mockResolvedValue({matchedCount:1}),findById:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue({overrides:{x:{key:'Save',value:'custom'}}})}) };
    const service=new StudioLanguageService(mock as any);
    const [save,reset]=normalizeTranslationChanges([{key:'Save',value:'custom'},{key:'Close',value:null}]);
    expect(await service.update([{key:'Save',value:'custom'},{key:'Close',value:null}])).toEqual([{key:'Save',value:'custom'}]);
    expect(mock.updateOne.mock.calls[1][1]).toEqual({$set:{['overrides.'+save.hash]:{key:'Save',value:'custom'}},$unset:{['overrides.'+reset.hash]:1}});
    const M=model('StudioLanguageCastTest',StudioLanguageSettingsSchema);
    const update=mock.updateOne.mock.calls[1][1];
    const query=M.updateOne({_id:'greek'},update);
    expect((query as any)._castUpdate(update)).toEqual(update);
  });
});
