from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('marks', '0015_remove_backup_evaluators')]
    operations = [
        migrations.AlterField(
            model_name='markentry', name='status',
            field=models.CharField(choices=[('NOT_STARTED', 'Not Started'), ('DRAFT', 'Draft'),
                                            ('SUBMITTED', 'Submitted'), ('SUPERSEDED', 'Superseded')],
                                   db_index=True, default='NOT_STARTED', max_length=16),
        ),
    ]
