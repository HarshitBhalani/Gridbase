import {
  MAX_ANSWER_LENGTH,
  MAX_FORMS,
  MAX_QUESTIONS,
  type AnswerInput,
  type CreateFormInput,
  type Field,
  type FormContent,
  type FormDetail,
  type OpenForm,
  type UpdateFormInput,
} from '@gridbase/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { newToken } from '../common/visitors.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { FormModel } from '../generated/prisma/models.js';
import { valueSchema } from '../tables/field-values.js';
import { RecordsService } from '../tables/records.service.js';
import { TablesService } from '../tables/tables.service.js';

const THANKS = 'Thank you. Your answer was sent.';
const detail = { id: true, name: true, tableId: true, content: true, token: true } as const;

const memberOf = (userId: string) => ({ workspace: { members: { some: { userId } } } });

/** As in WorkspacesService, anything the user may not see is reported as "not found". */
@Injectable()
export class FormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
  ) {}

  async list(userId: string, baseId: string): Promise<FormDetail[]> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, ...memberOf(userId) },
      select: { id: true },
    });
    if (!base) throw new NotFoundException('Base not found');
    const forms = await this.prisma.form.findMany({
      where: { table: { baseId } },
      select: detail,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return forms.map(toForm);
  }

  /** A new form asks for every field, in the order of the table. It starts closed. */
  async create(userId: string, { name, tableId }: CreateFormInput): Promise<FormDetail> {
    const { baseId, fields } = await this.tables.get({ userId }, tableId);
    if ((await this.prisma.form.count({ where: { table: { baseId } } })) >= MAX_FORMS) {
      throw new BadRequestException(`A base can have up to ${MAX_FORMS} forms`);
    }
    const content: FormContent = {
      description: '',
      thanks: THANKS,
      questions: fields
        .filter(isAskable)
        .slice(0, MAX_QUESTIONS)
        .map(({ id }, index) => ({ fieldId: id, label: '', help: '', required: index === 0 })),
    };
    const form = await this.prisma.form.create({
      data: { id: newId('form'), tableId, name, content },
      select: detail,
    });
    return toForm(form);
  }

  async update(userId: string, id: string, { name, content }: UpdateFormInput) {
    await this.find(userId, id);
    const form = await this.prisma.form.update({
      where: { id },
      data: { name, content },
      select: detail,
    });
    return toForm(form);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.find(userId, id);
    await this.prisma.form.deleteMany({ where: { id } });
  }

  /** Opening a form again makes a new link, so an old one never comes back to life. */
  async share(userId: string, id: string, shared: boolean): Promise<FormDetail> {
    const { token } = await this.find(userId, id);
    const form = await this.prisma.form.update({
      where: { id },
      data: { token: shared ? (token ?? newToken()) : null },
      select: detail,
    });
    return toForm(form);
  }

  async open(token: string): Promise<OpenForm> {
    const { form, questions } = await this.findOpen(token);
    return {
      name: form.name,
      description: form.content.description,
      thanks: form.content.thanks,
      questions: questions.map(({ field: { id, type, choices }, label, help, required }) => ({
        id,
        type,
        label,
        help,
        required,
        choices,
      })),
    };
  }

  /** Adds a record. Errors use the words of the form, not those of the table. */
  async answer(token: string, { values, website }: AnswerInput): Promise<void> {
    const { form, baseId, questions } = await this.findOpen(token);
    const asked = new Set(questions.map(({ field }) => field.id));
    if (questions.length === 0 || Object.keys(values).some((id) => !asked.has(id))) {
      throw new BadRequestException('This form has changed. Load the page again.');
    }
    const checked = questions.map(({ field, label, required }) => {
      const value = values[field.id] ?? null;
      const result = valueSchema(field).safeParse(value);
      if (!result.success) {
        throw new BadRequestException(`${label}: ${result.error.issues[0]!.message}`);
      }
      if (typeof result.data === 'string' && result.data.length > MAX_ANSWER_LENGTH) {
        throw new BadRequestException(`${label}: Use up to ${MAX_ANSWER_LENGTH} characters`);
      }
      const empty = result.data === null || result.data === false || isBlank(result.data);
      if (required && empty) throw new BadRequestException(`${label}: An answer is needed`);
      return [field.id, result.data] as const;
    });
    // Programs that send spam should not learn that it did not work.
    if (website) return;
    const record = { values: Object.fromEntries(checked) };
    await this.records.create({ baseId }, form.tableId, { records: [record] });
  }

  private async find(userId: string, id: string) {
    const form = await this.prisma.form.findFirst({
      where: { id, table: { base: memberOf(userId) } },
      select: { token: true },
    });
    if (!form) throw new NotFoundException('Form not found');
    return form;
  }

  /** Leaves out questions about fields that were deleted, or that a form cannot ask for. */
  private async findOpen(token: string) {
    const found = await this.prisma.form.findUnique({
      where: { token },
      select: { ...detail, table: { select: { baseId: true } } },
    });
    if (!found) throw new NotFoundException('This form is closed');
    const form = toForm(found);
    const { baseId } = found.table;
    const { fields } = await this.tables.get({ baseId }, form.tableId);
    const known = new Map<string, Field>(
      fields.filter(isAskable).map((field) => [field.id, field]),
    );
    const questions = form.content.questions.flatMap(({ fieldId, label, ...question }) => {
      const field = known.get(fieldId);
      return field ? [{ ...question, field, label: label.trim() || field.name }] : [];
    });
    return { form, baseId, questions };
  }
}

/** Strangers cannot put files on the server. */
const isAskable = ({ type }: Field) => type !== 'FILES';

const isBlank = (value: unknown) => typeof value === 'string' && value.trim() === '';

function toForm({
  id,
  name,
  tableId,
  content,
  token,
}: Pick<FormModel, keyof typeof detail>): FormDetail {
  return { id, name, tableId, token, content: content as Prisma.JsonObject as FormContent };
}
